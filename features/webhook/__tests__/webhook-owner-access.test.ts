import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const transactions = vi.hoisted(() => ({ run: vi.fn((fn: () => Promise<unknown>) => fn()) }));
vi.mock("@/core/decorators/transaction-runner", () => ({ runInTransaction: transactions.run }));

import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";

import { Resource } from "@/generated/prisma";
import { transactionStorage } from "@/core/decorators/transaction-context";
import { DomainEvent } from "@/features/event/domain-events";
import { WebhookOwnerGuard, webhookOwnerPauseReason, type WebhookOwnerState } from "../webhook-owner-access";
import { WebhookOwnerAccessListener } from "../webhook-owner-access.listener";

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

describe("WebhookOwnerGuard", () => {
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
});

describe("WebhookOwnerAccessListener", () => {
  it.each([DomainEvent.USER_UPDATED, DomainEvent.ROLE_UPDATED, DomainEvent.ROLE_DELETED])(
    "reviews the workspace's webhooks in a transaction of its own after %s",
    async (event) => {
      transactions.run.mockClear();
      const review = vi.fn(() => Promise.resolve([]));
      const listener = new WebhookOwnerAccessListener({ review });

      expect(listener.handles(event)).toBe(true);
      await listener.handle(event, { companyId: COMPANY } as never);

      expect(review).toHaveBeenCalledExactlyOnceWith(COMPANY);
      expect(transactions.run).toHaveBeenCalledWith(expect.any(Function), { companyId: COMPANY });
    },
  );

  it("waits until the member or role change has committed", async () => {
    const review = vi.fn(() => Promise.resolve([]));
    const listener = new WebhookOwnerAccessListener({ review });
    const store = { afterCommit: [] as Array<() => Promise<void>> };

    await transactionStorage.run(store as never, () =>
      listener.handle(DomainEvent.ROLE_UPDATED, { companyId: COMPANY } as never),
    );
    expect(review).not.toHaveBeenCalled();

    await Promise.all(store.afterCommit.map((commit) => commit()));
    expect(review).toHaveBeenCalledExactlyOnceWith(COMPANY);
  });

  it("never fails the member or role change it follows", async () => {
    const listener = new WebhookOwnerAccessListener({ review: () => Promise.reject(new Error("database busy")) });

    await expect(listener.handle(DomainEvent.USER_UPDATED, { companyId: COMPANY } as never)).resolves.toBeUndefined();
  });
});
