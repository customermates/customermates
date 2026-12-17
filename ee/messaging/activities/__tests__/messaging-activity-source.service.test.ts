import type { RecordIdentityReader } from "@/features/records/record-identity-reader";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { MessagingAttendee, MessagingMessage } from "../../messaging.schema";
import type { MessagingActivitiesRepo, RecordActivityMessage } from "../messaging-activities.repo";

import { describe, expect, it } from "vitest";

import { MessagingActivitySourceService } from "../messaging-activity-source.service";

const TYPE_ID = "00000000-0000-4000-8000-000000000001";
const MESSAGES = 25;
const LINKS_PER_MESSAGE = 5;

const ref = (n: number): RecordRef => ({
  typeId: TYPE_ID,
  recordId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
});

function attendee(identifier: string): MessagingAttendee {
  return { attendeeId: identifier, displayName: null, identifier, records: [] };
}

function message(id: string): RecordActivityMessage {
  return {
    message: {
      id,
      provider: "email",
      direction: "outbound",
      sender: attendee(`sender-${id}@example.com`),
      recipients: { to: [attendee("shared@example.com")], cc: [], bcc: [] },
    } as unknown as MessagingMessage,
    thread: { id: `thread-${id}` } as RecordActivityMessage["thread"],
    senderIsMine: false,
  };
}

const messageIds = Array.from({ length: MESSAGES }, (_, index) => `message-${index}`);

// Links arrive interleaved across messages, the way one query over many messages returns them.
const links = Array.from({ length: LINKS_PER_MESSAGE }, (_, round) =>
  messageIds.map((id, index) => ({ id, ref: ref(round * MESSAGES + index) })),
).flat();

function service(messageRecords: Array<{ id: string; ref: RecordRef }>) {
  const repo: MessagingActivitiesRepo = {
    messagesCompanyWide: (ids) => Promise.resolve(ids.map(message)),
    activitiesCompanyWide: () => Promise.resolve([]),
    calendarEventsCompanyWide: () => Promise.resolve([]),
    messageRecords: () => Promise.resolve(messageRecords),
  };
  const identities = {
    resolve: (pairs: Array<{ provider: string; value: string }>) =>
      Promise.resolve(
        pairs
          .filter((pair) => pair.value === "shared@example.com")
          .map((pair) => ({ ...pair, records: [{ ref: ref(9999), typeLabel: "", typePluralLabel: "", title: "" }] })),
      ),
  } as unknown as RecordIdentityReader;

  return new MessagingActivitySourceService(repo, identities, { require: () => Promise.resolve(null) });
}

const page = messageIds.map((id) => ({ id, kind: "message" as const, at: "2026-12-01T00:00:00.000Z" }));

describe("MessagingActivitySourceService.entries", () => {
  it("lists each message's linked records in link order, then its attendees' records", async () => {
    const entries = await service(links).entries(page, {} as RecordModel, new Map());

    expect(entries.map((entry) => entry.id)).toEqual(messageIds);
    for (const [index, entry] of entries.entries()) {
      const linked = Array.from({ length: LINKS_PER_MESSAGE }, (_, round) => ref(round * MESSAGES + index));
      expect(entry.refs).toEqual([...linked, ref(9999)]);
    }
  });

  it("gives a message without links only its attendees' records", async () => {
    const entries = await service([]).entries(page.slice(0, 1), {} as RecordModel, new Map());

    expect(entries[0].refs).toEqual([ref(9999)]);
  });

  it("reads each link once however many messages share the page", async () => {
    let reads = 0;
    const counted = links.map((link) => ({
      get id() {
        reads += 1;
        return link.id;
      },
      ref: link.ref,
    }));

    await service(counted).entries(page, {} as RecordModel, new Map());

    expect(reads).toBe(links.length);
  });
});
