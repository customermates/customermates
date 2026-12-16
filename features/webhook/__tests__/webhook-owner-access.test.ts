import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/observability/server", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";

import { Resource } from "@/generated/prisma";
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

describe("webhookOwnerPauseReason", () => {
  it("keeps a webhook whose owner can still receive every event", () => {
    expect(webhookOwnerPauseReason(["messaging.message.received", "record.created"], access())).toBeNull();
  });

  it("pauses a webhook without an active owner", () => {
    expect(webhookOwnerPauseReason(["messaging.message.received"], null)).toBe("ownerInactive");
  });

  it("pauses a webhook whose owner can no longer read one of its events", () => {
    const withoutInbox = access({
      readsAllOfSystem: (resource) => resource !== Resource.inboxMessages,
    });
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
      pauseForOwnerUnscoped: vi.fn((_companyId: string, ids: string[]) => Promise.resolve(ids)),
    };
    const reader = {
      readerAccess: vi.fn((_companyId: string, userId: string) => Promise.resolve(accessByUser[userId])),
    };
    const notify = vi.fn(() => Promise.resolve());
    return {
      guard: new WebhookOwnerGuard(reader, repo, () => ({ notify })),
      repo,
      reader,
      notify,
    };
  }

  it("pauses only the webhooks whose owner lost access, with the reason, and announces them", async () => {
    const {
      guard: owners,
      repo,
      reader,
      notify,
    } = guard(
      [
        {
          id: "kept",
          ownerUserId: "reader",
          events: ["messaging.message.received"],
        },
        { id: "also-kept", ownerUserId: "reader", events: ["record.created"] },
        {
          id: "left",
          ownerUserId: "left",
          events: ["messaging.message.received"],
        },
        {
          id: "ownerless",
          ownerUserId: null,
          events: ["messaging.message.received"],
        },
        {
          id: "lost",
          ownerUserId: "no-inbox",
          events: ["messaging.message.received"],
        },
      ],
      {
        reader: access(),
        left: null,
        "no-inbox": access({ readsAllOfSystem: () => false }),
      },
    );

    expect((await owners.review(COMPANY)).sort()).toEqual(["left", "lost", "ownerless"]);

    expect(repo.pauseForOwnerUnscoped).toHaveBeenCalledWith(COMPANY, ["left", "ownerless"], "ownerInactive");
    expect(repo.pauseForOwnerUnscoped).toHaveBeenCalledWith(COMPANY, ["lost"], "ownerAccessLost");
    expect(reader.readerAccess).toHaveBeenCalledTimes(3);
    expect(notify.mock.calls.flat()).toEqual([["left", "ownerless"], ["lost"]]);
  });

  it("announces nothing when nothing was paused", async () => {
    const {
      guard: owners,
      repo,
      notify,
    } = guard([{ id: "kept", ownerUserId: "reader", events: ["record.created"] }], {
      reader: access(),
    });

    expect(await owners.review(COMPANY)).toEqual([]);
    expect(repo.pauseForOwnerUnscoped).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("WebhookOwnerAccessListener", () => {
  it.each([DomainEvent.USER_UPDATED, DomainEvent.ROLE_UPDATED, DomainEvent.ROLE_DELETED])(
    "reviews the workspace's webhooks after %s",
    async (event) => {
      const review = vi.fn(() => Promise.resolve([]));
      const listener = new WebhookOwnerAccessListener({ review });

      expect(listener.handles(event)).toBe(true);
      await listener.handle(event, { companyId: COMPANY } as never);

      expect(review).toHaveBeenCalledExactlyOnceWith(COMPANY);
    },
  );

  it("never fails the member or role change it follows", async () => {
    const listener = new WebhookOwnerAccessListener({
      review: () => Promise.reject(new Error("database busy")),
    });

    await expect(
      listener.handle(DomainEvent.USER_UPDATED, {
        companyId: COMPANY,
      } as never),
    ).resolves.toBeUndefined();
  });
});
