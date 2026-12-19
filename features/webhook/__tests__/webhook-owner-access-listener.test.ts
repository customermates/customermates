import { describe, expect, it, vi } from "vitest";

import { DomainEvent } from "@/features/event/domain-events";

import { WebhookOwnerAccessListener } from "../webhook-owner-access.listener";

const COMPANY = "00000000-0000-4000-8000-000000000001";

function listener() {
  const scheduler = { schedule: vi.fn(() => Promise.resolve()) };
  return { scheduler, listener: new WebhookOwnerAccessListener(scheduler) };
}

describe("WebhookOwnerAccessListener", () => {
  it.each([DomainEvent.ROLE_UPDATED, DomainEvent.ROLE_DELETED])(
    "schedules a review of the workspace's webhooks after %s",
    async (event) => {
      const { scheduler, listener: owners } = listener();

      expect(owners.handles(event)).toBe(true);
      await owners.handle(event, { companyId: COMPANY } as never);

      expect(scheduler.schedule).toHaveBeenCalledExactlyOnceWith(COMPANY);
    },
  );

  it("schedules a review when a member's role changes", async () => {
    const { scheduler, listener: owners } = listener();

    await owners.handle(DomainEvent.USER_UPDATED, {
      companyId: COMPANY,
      payload: { changes: { role: { previous: "Sales", current: "Support" } } },
    } as never);

    expect(scheduler.schedule).toHaveBeenCalledExactlyOnceWith(COMPANY);
  });

  it("leaves other member updates alone, such as a new name", async () => {
    const { scheduler, listener: owners } = listener();

    await owners.handle(DomainEvent.USER_UPDATED, {
      companyId: COMPANY,
      payload: { changes: { firstName: { previous: "Ada", current: "Grace" } } },
    } as never);

    expect(scheduler.schedule).not.toHaveBeenCalled();
  });
});
