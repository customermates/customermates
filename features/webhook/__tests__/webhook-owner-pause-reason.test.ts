import { describe, expect, it } from "vitest";

import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";

import { Resource } from "@/generated/prisma";

import { webhookOwnerPauseReason } from "../webhook-event-access";

function access(overrides: Partial<RecordReaderAccess> = {}): RecordReaderAccess {
  return {
    readsEveryList: false,
    readsAllRecordsOfEveryList: false,
    canReadSystem: () => true,
    readsAllOfSystem: () => true,
    readableTypeIds: new Set(["type-1"]),
    ...overrides,
  };
}

describe("webhookOwnerPauseReason", () => {
  it("keeps a webhook whose owner can still receive every event", () => {
    expect(webhookOwnerPauseReason(["messaging.message.received", "record.created"], access())).toBeNull();
  });

  it("pauses a webhook without an active owner", () => {
    expect(webhookOwnerPauseReason(["messaging.message.received"], null)).toBe("ownerInactive");
  });

  it("pauses a webhook whose owner can no longer read one of its events", () => {
    const withoutInbox = access({ readsAllOfSystem: (resource) => resource !== Resource.inboxMessages });
    expect(webhookOwnerPauseReason(["record.created", "messaging.message.received"], withoutInbox)).toBe(
      "ownerAccessLost",
    );
    expect(webhookOwnerPauseReason(["record.created"], access({ readableTypeIds: new Set() }))).toBe("ownerAccessLost");
  });

  it("ignores retired events, which no longer deliver anything", () => {
    expect(webhookOwnerPauseReason(["contact.created", "messaging.message.received"], access())).toBeNull();
  });
});
