import { describe, expect, it, vi } from "vitest";

import { DomainEvent } from "@/features/event/domain-events";

import { WelcomeEmailListener } from "../welcome-email.listener";

const USER = "00000000-0000-4000-8000-000000000002";

function listener() {
  const dispatcher = { dispatch: vi.fn() };
  return { dispatcher, listener: new WelcomeEmailListener(dispatcher) };
}

describe("WelcomeEmailListener", () => {
  it.each([
    ["the owner of a new workspace", DomainEvent.USER_REGISTERED, { status: "active" }],
    [
      "a member who was let in",
      DomainEvent.USER_UPDATED,
      { changes: { status: { previous: "pendingAuthorization", current: "active" } } },
    ],
  ])("welcomes %s", async (_who, event, payload) => {
    const { dispatcher, listener: welcome } = listener();

    expect(welcome.handles(event)).toBe(true);
    await welcome.handle(event, { entityId: USER, userId: "admin", payload } as never);

    expect(dispatcher.dispatch).toHaveBeenCalledExactlyOnceWith(USER);
  });

  it.each([
    ["an invited member who waits for approval", DomainEvent.USER_REGISTERED, { status: "pendingAuthorization" }],
    [
      "a member who was refused",
      DomainEvent.USER_UPDATED,
      { changes: { status: { previous: "pendingAuthorization", current: "inactive" } } },
    ],
    [
      "a member with a new role",
      DomainEvent.USER_UPDATED,
      { changes: { role: { previous: "Sales", current: "Lead" } } },
    ],
  ])("leaves %s alone", async (_who, event, payload) => {
    const { dispatcher, listener: welcome } = listener();

    await welcome.handle(event, { entityId: USER, userId: "admin", payload } as never);

    expect(dispatcher.dispatch).not.toHaveBeenCalled();
  });
});
