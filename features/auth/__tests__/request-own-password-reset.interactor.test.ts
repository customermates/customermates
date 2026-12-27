import type { AuthService } from "../auth.service";

import { describe, expect, it, vi } from "vitest";

import { RequestOwnPasswordResetInteractor } from "../request-own-password-reset.interactor";

function buildInteractor(session: { user: { email: string } } | null) {
  const requestPasswordReset = vi.fn().mockResolvedValue(undefined);
  const interactor = new RequestOwnPasswordResetInteractor({
    getInteractiveSession: vi.fn().mockResolvedValue(session),
    requestPasswordReset,
  } as unknown as AuthService);
  return { interactor, requestPasswordReset };
}

describe("RequestOwnPasswordResetInteractor", () => {
  it("sends the password mail only to the address of the person who is signed in", async () => {
    const { interactor, requestPasswordReset } = buildInteractor({ user: { email: "owner@example.com" } });

    await expect(interactor.invoke()).resolves.toEqual({ sentTo: "owner@example.com" });
    expect(requestPasswordReset).toHaveBeenCalledExactlyOnceWith("owner@example.com");
  });

  it("sends nothing without a browser session", async () => {
    const { interactor, requestPasswordReset } = buildInteractor(null);

    await expect(interactor.invoke()).resolves.toEqual({ sentTo: null });
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });
});
