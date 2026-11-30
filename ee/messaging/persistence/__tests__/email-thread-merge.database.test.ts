import type { IngestMessage } from "../../messaging.schema";

import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MessagingMessageDirection, MessagingMessageOrigin, MessagingProvider } from "@/generated/prisma";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createTestMessagingRepo } from "@/tests/helpers/messaging-repository";

import { mergeSplitEmailThreads } from "../../ingest/backfill/merge-split-email-threads";
import { PrismaThreadRecordsRepo } from "../../thread-records/prisma-thread-records.repository";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("a reply the provider threads under its parent message stays in the conversation", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const ownerId = randomUUID();
  const accountId = randomUUID();
  const self = "owner@example.invalid";
  const contact = "contact@example.invalid";

  const attendee = (identifier: string, isSelf = false) => ({
    attendeeId: identifier,
    identifier,
    displayName: null,
    pictureUrl: null,
    profileUrl: null,
    headline: null,
    occupation: null,
    isSelf,
    records: [],
  });

  function email(args: {
    id: string;
    threadId: string;
    sentAt: string;
    outbound?: boolean;
    folderIds?: string[];
  }): IngestMessage {
    const outbound = args.outbound ?? false;
    return {
      unipileMessageId: `uid-${args.id}`,
      providerMessageId: `<${args.id}@example.invalid>`,
      unipileThreadId: `<${args.threadId}@example.invalid>`,
      provider: MessagingProvider.mail,
      direction: outbound ? MessagingMessageDirection.outbound : MessagingMessageDirection.inbound,
      origin: MessagingMessageOrigin.external,
      subject: "Community hub",
      bodyHtml: `<p>${args.id}</p>`,
      bodyText: args.id,
      previewText: null,
      sender: attendee(outbound ? self : contact, outbound),
      recipients: { to: [attendee(outbound ? contact : self, !outbound)], cc: [], bcc: [] },
      attachmentsMeta: [],
      folderIds: args.folderIds ?? [outbound ? "F_SENT" : "F_INBOX"],
      reactions: [],
      isEvent: false,
      isDeleted: false,
      isHidden: false,
      sentAt: new Date(args.sentAt),
    };
  }

  const merge = () =>
    mergeSplitEmailThreads(createTestMessagingRepo(), new PrismaThreadRecordsRepo(), {
      companyId,
      connectedAccountId: accountId,
    });

  const ingest = (message: IngestMessage, backfill = true) =>
    createTestMessagingRepo().ingestMessageUnscoped({ companyId, connectedAccountId: accountId, message, backfill });

  async function threadOf(id: string): Promise<string> {
    const { rows } = await client.query<{ threadId: string }>(
      'SELECT "messagingThreadId" AS "threadId" FROM "MessagingMessage" WHERE "connectedAccountId" = $1 AND "unipileMessageId" = $2',
      [accountId, `uid-${id}`],
    );
    return rows[0].threadId;
  }

  async function threads() {
    const { rows } = await client.query<{ id: string; state: string; lastMessageAt: Date | null }>(
      'SELECT id, state, "lastMessageAt" FROM "MessagingThread" WHERE "connectedAccountId" = $1 ORDER BY "createdAt"',
      [accountId],
    );
    return rows;
  }

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" (id,"updatedAt") VALUES ($1,NOW())', [companyId]);
    await client.query(
      'INSERT INTO "User" (id,email,"firstName","lastName","companyId","updatedAt") VALUES ($1,$2,\'Thread\',\'Owner\',$3,NOW())',
      [ownerId, `thread-merge-${ownerId}@example.invalid`, companyId],
    );
    await client.query(
      `INSERT INTO "ConnectedAccount" (id,"companyId","userId",provider,"unipileAccountId",status,"emailAddress","sentFolderIds","updatedAt")
       VALUES ($1,$2,$3,'mail',$1,'ok',$4,ARRAY['F_SENT'],NOW())`,
      [accountId, companyId, ownerId, self],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Company" WHERE id = $1', [companyId]);
    await client.end();
  });

  beforeEach(async () => {
    await client.query('DELETE FROM "MessagingThread" WHERE "companyId" = $1', [companyId]);
  });

  it("files a re-imported reply into the thread of the message it answers", async () => {
    await ingest(email({ id: "root", threadId: "root", sentAt: "2026-11-12T10:30:00Z", outbound: true }));
    await ingest(email({ id: "answer", threadId: "root", sentAt: "2026-11-20T13:38:00Z" }));

    await ingest(email({ id: "reply", threadId: "answer", sentAt: "2026-11-20T15:02:00Z", outbound: true }));

    expect(await threadOf("reply")).toBe(await threadOf("root"));
    expect(await threads()).toHaveLength(1);
  });

  it("starts a new thread when the provider thread names no stored message", async () => {
    await ingest(email({ id: "root", threadId: "root", sentAt: "2026-11-12T10:30:00Z" }));

    await ingest(email({ id: "elsewhere", threadId: "unknown-parent", sentAt: "2026-11-20T15:02:00Z" }));

    expect(await threadOf("elsewhere")).not.toBe(await threadOf("root"));
    expect(await threads()).toHaveLength(2);
  });

  it("merges a thread split off before the fix back into the conversation, with participants and state", async () => {
    await ingest(email({ id: "reply", threadId: "answer", sentAt: "2026-11-20T15:02:00Z", outbound: true }));
    await ingest(email({ id: "later", threadId: "answer", sentAt: "2026-11-21T09:00:00Z" }), false);
    await ingest(email({ id: "root", threadId: "root", sentAt: "2026-11-12T10:30:00Z", outbound: true }));
    await ingest(email({ id: "answer", threadId: "root", sentAt: "2026-11-20T13:38:00Z" }));
    const original = await threadOf("root");
    const split = await threadOf("reply");
    expect(split).not.toBe(original);
    await client.query("UPDATE \"MessagingThread\" SET state = 'closed' WHERE id = $1", [original]);
    await client.query(
      `INSERT INTO "MessagingThreadParticipant" (id,"companyId","messagingThreadId",provider,"providerUserId",identifier,"identityLookupValue","updatedAt")
       VALUES ($1,$2,$3,'mail','cc@example.invalid','cc@example.invalid','cc@example.invalid',NOW())`,
      [randomUUID(), companyId, split],
    );

    const merged = await merge();

    expect(merged).toBe(1);
    for (const id of ["root", "answer", "reply", "later"]) expect(await threadOf(id)).toBe(original);
    const remaining = await threads();
    expect(remaining.map((thread) => thread.id)).toEqual([original]);
    expect(remaining[0].state).toBe("unread");
    expect(remaining[0].lastMessageAt?.toISOString()).toBe("2026-11-21T09:00:00.000Z");
    const { rows } = await client.query<{ identifier: string }>(
      'SELECT identifier FROM "MessagingThreadParticipant" WHERE "messagingThreadId" = $1 ORDER BY identifier',
      [original],
    );
    expect(rows.map((row) => row.identifier)).toEqual(expect.arrayContaining(["cc@example.invalid", contact]));

    expect(await merge()).toBe(0);
  });

  it("leaves separate conversations alone", async () => {
    await ingest(email({ id: "first", threadId: "first", sentAt: "2026-11-12T10:30:00Z" }));
    await ingest(email({ id: "second", threadId: "second", sentAt: "2026-11-13T10:30:00Z" }));

    expect(await merge()).toBe(0);
    expect(await threads()).toHaveLength(2);
  });
});
