import { describe, expect, it, vi } from "vitest";

import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";
import type { WebhookOwnerState } from "../webhook-owner-pause.repo";

import { WebhookOwnerGuard } from "../webhook-owner-guard";

const COMPANY = "00000000-0000-4000-8000-000000000001";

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

function webhook(id: string, ownerUserId: string | null, events: string[], recordOwnerUserId: string | null = null) {
  return { id, ownerUserId, events, recordOwnerUserId } satisfies WebhookOwnerState;
}

function guard(webhooks: WebhookOwnerState[], accessByUser: Record<string, RecordReaderAccess | null>) {
  const repo = {
    findEnabledWebhookOwnersUnscoped: vi.fn(() => Promise.resolve(webhooks)),
    pauseForOwnerUnscoped: vi.fn((_companyId: string, checked: Array<{ id: string }>) =>
      Promise.resolve(checked.map((entry) => entry.id)),
    ),
  };
  const reader = {
    readerAccess: vi.fn((_companyId: string, userId: string) => Promise.resolve(accessByUser[userId])),
  };
  const notify = vi.fn(() => Promise.resolve());
  return { owners: new WebhookOwnerGuard(reader, repo, () => ({ notify })), repo, reader, notify };
}

describe("WebhookOwnerGuard", () => {
  it("pauses only the webhooks whose owner lost access, with the reason and the owner it checked", async () => {
    const { owners, repo, reader, notify } = guard(
      [
        webhook("kept", "reader", ["messaging.message.received"]),
        webhook("also-kept", "reader", ["record.created"], "reader"),
        webhook("left", "left", ["messaging.message.received"]),
        webhook("ownerless", null, ["messaging.message.received"]),
        webhook("lost", "no-inbox", ["messaging.message.received"]),
        webhook("record-owner-left", "reader", ["record.created"], "left"),
      ],
      { reader: access(), left: null, "no-inbox": access({ readsAllOfSystem: () => false }) },
    );

    expect((await owners.review(COMPANY)).sort()).toEqual(["left", "lost", "ownerless", "record-owner-left"]);

    expect(repo.pauseForOwnerUnscoped).toHaveBeenCalledWith(
      COMPANY,
      [
        { id: "left", ownerUserId: "left" },
        { id: "ownerless", ownerUserId: null },
        { id: "record-owner-left", ownerUserId: "reader" },
      ],
      "ownerInactive",
    );
    expect(repo.pauseForOwnerUnscoped).toHaveBeenCalledWith(
      COMPANY,
      [{ id: "lost", ownerUserId: "no-inbox" }],
      "ownerAccessLost",
    );
    expect(reader.readerAccess).toHaveBeenCalledTimes(3);
    expect(notify.mock.calls.flat()).toEqual([["left", "ownerless", "record-owner-left"], ["lost"]]);
  });

  it("announces nothing when nothing was paused", async () => {
    const { owners, repo, notify } = guard([webhook("kept", "reader", ["record.created"])], { reader: access() });

    expect(await owners.review(COMPANY)).toEqual([]);
    expect(repo.pauseForOwnerUnscoped).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("pauses the webhooks a released member owns or gives record access to, and no other", async () => {
    const { owners, repo, reader } = guard(
      [
        webhook("owned", "leaving", ["messaging.message.received"]),
        webhook("record-access", "reader", ["record.created"], "leaving"),
        webhook("other", "reader", ["messaging.message.received"]),
      ],
      {},
    );

    expect(await owners.pauseOwnedBy(COMPANY, "leaving")).toEqual(["owned", "record-access"]);
    expect(repo.pauseForOwnerUnscoped).toHaveBeenCalledExactlyOnceWith(
      COMPANY,
      [
        { id: "owned", ownerUserId: "leaving" },
        { id: "record-access", ownerUserId: "reader" },
      ],
      "ownerInactive",
    );
    expect(reader.readerAccess).not.toHaveBeenCalled();
  });
});
