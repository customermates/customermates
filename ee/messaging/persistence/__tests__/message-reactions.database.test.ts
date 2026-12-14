import type { MessageReactionEntry } from "../../messaging.schema";

import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { getConnectedAccountRepo, getRecordAccessPolicy, getRecordIdentityReader, getRecordRepo } from "@/core/di";
import { PrismaMessagingRepo } from "../prisma-messaging.repository";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

function reaction(attendeeId: string, value: string, isSelf = false): MessageReactionEntry {
  return { value, attendeeId, attendeeDisplayName: attendeeId, isSelf };
}

describeDatabase("reactions on a stored message on PostgreSQL", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const ownerId = randomUUID();
  const accountId = randomUUID();
  const roleId = randomUUID();
  const threadId = randomUUID();
  const unipileMessageId = `message-${randomUUID()}`;
  const ownerEmail = `reactions-owner-${ownerId}@example.invalid`;
  const repo = new PrismaMessagingRepo(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordIdentityReader(),
    getConnectedAccountRepo(),
  );

  beforeAll(async () => {
    await client.connect();
    await client.query('INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP)', [companyId]);
    await client.query(
      'INSERT INTO "UserRole" ("id", "name", "isSystemRole", "companyId", "updatedAt") VALUES ($1, $2, TRUE, $3, CURRENT_TIMESTAMP)',
      [roleId, "Admin", companyId],
    );
    await client.query(
      'INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "roleId", "status", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, \'active\', CURRENT_TIMESTAMP)',
      [ownerId, ownerEmail, "Reaction", "Owner", companyId, roleId],
    );
    await client.query(
      'INSERT INTO "ConnectedAccount" ("id", "companyId", "userId", "provider", "unipileAccountId", "status", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)',
      [accountId, companyId, ownerId, MessagingProvider.whatsapp, `unipile-${accountId}`, "ok"],
    );
    await client.query(
      'INSERT INTO "MessagingThread" ("id", "companyId", "connectedAccountId", "provider", "type", "unipileThreadId", "lastMessageAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
      [threadId, companyId, accountId, MessagingProvider.whatsapp, "group", `thread-${threadId}`],
    );
    await client.query(
      `INSERT INTO "MessagingMessage"
         ("id", "companyId", "messagingThreadId", "connectedAccountId", "unipileMessageId", "provider",
          "direction", "origin", "sender", "recipients", "bodyText", "isDraft", "sentAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, 'inbound', 'unipile', $7::jsonb, $8::jsonb, 'Lunch at noon?', false,
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        randomUUID(),
        companyId,
        threadId,
        accountId,
        unipileMessageId,
        MessagingProvider.whatsapp,
        JSON.stringify({ attendeeId: "ana", identifier: "ana", displayName: "Ana", isSelf: false, records: [] }),
        JSON.stringify({ to: [], cc: [], bcc: [] }),
      ],
    );
  });

  afterAll(async () => {
    await client.query('DELETE FROM "Company" WHERE "id" = $1', [companyId]);
    await client.end();
  });

  async function react(entry: MessageReactionEntry) {
    return repo.mergeMessageReactionUnscoped({
      companyId,
      connectedAccountId: accountId,
      unipileMessageId,
      reaction: entry,
    });
  }

  async function stored() {
    const { rows } = await client.query<{ reactions: MessageReactionEntry[] }>(
      'SELECT "reactions" FROM "MessagingMessage" WHERE "companyId" = $1 AND "unipileMessageId" = $2',
      [companyId, unipileMessageId],
    );
    return rows[0]?.reactions.map(({ attendeeId, value, isSelf }) => ({ attendeeId, value, isSelf }));
  }

  it("keeps every person's reaction, replaces a changed one and drops a removed one", async () => {
    expect(await react(reaction("ana", "👍"))).toEqual({ id: expect.any(String), messagingThreadId: threadId });
    await react(reaction("ben", "❤️"));
    await react(reaction("", "😂", true));
    expect(await stored()).toEqual([
      { attendeeId: "ana", value: "👍", isSelf: false },
      { attendeeId: "ben", value: "❤️", isSelf: false },
      { attendeeId: "", value: "😂", isSelf: true },
    ]);

    await react(reaction("ana", "🎉"));
    await react(reaction("ben", ""));
    expect(await stored()).toEqual([
      { attendeeId: "", value: "😂", isSelf: true },
      { attendeeId: "ana", value: "🎉", isSelf: false },
    ]);
  });

  it("answers nothing for a message it does not store", async () => {
    expect(
      await repo.mergeMessageReactionUnscoped({
        companyId,
        connectedAccountId: accountId,
        unipileMessageId: "message-unknown",
        reaction: reaction("ana", "👍"),
      }),
    ).toBeNull();
  });
});
