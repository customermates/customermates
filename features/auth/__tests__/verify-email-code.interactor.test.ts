import type { AuthService } from "../auth.service";
import type { PendingSignup } from "../pending-signup-codec";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { VerifyEmailCodeInteractor } from "../verify-email-code.interactor";

const newSignup: PendingSignup = { email: "new@example.com", authUserId: "new-user" };

function buildInteractor(
  session: { email: string; emailVerified?: boolean } | null,
  signup: PendingSignup | null = null,
) {
  const verifyEmailCode = vi.fn().mockResolvedValue({ ok: true });
  const forgetPendingSignup = vi.fn().mockResolvedValue(undefined);
  const isFreshPendingSignup = vi.fn().mockResolvedValue(true);
  const getInteractiveSession = vi
    .fn()
    .mockResolvedValue(
      session ? { user: { email: session.email, emailVerified: session.emailVerified ?? false } } : null,
    );
  const interactor = new VerifyEmailCodeInteractor({
    getInteractiveSession,
    verifyEmailCode,
    forgetPendingSignup,
    pendingSignup: vi.fn().mockResolvedValue(signup),
    isFreshPendingSignup,
  } as unknown as AuthService);

  return { interactor, verifyEmailCode, getInteractiveSession, forgetPendingSignup, isFreshPendingSignup };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("VerifyEmailCodeInteractor", () => {
  it("checks the code against the address of the signed-in browser session, never one the caller names", async () => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com" });

    await expect(
      interactor.invoke({ code: "123456", email: "victim@example.com" } as unknown as { code: string }),
    ).resolves.toEqual({ ok: true });
    expect(verifyEmailCode).toHaveBeenCalledExactlyOnceWith("owner@example.com", "123456");
  });

  it("refuses without a browser session or a pending sign-up, so a code alone confirms nothing", async () => {
    const { interactor, verifyEmailCode } = buildInteractor(null);

    await expect(interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: false, error: "signedOut" });
    expect(verifyEmailCode).not.toHaveBeenCalled();
  });

  it("confirms the address this browser signed up with and then forgets the pending sign-up", async () => {
    const { interactor, verifyEmailCode, forgetPendingSignup, isFreshPendingSignup } = buildInteractor(null, newSignup);

    await expect(interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: true });
    expect(isFreshPendingSignup).toHaveBeenCalledExactlyOnceWith(newSignup);
    expect(verifyEmailCode).toHaveBeenCalledExactlyOnceWith("new@example.com", "123456");
    expect(forgetPendingSignup).toHaveBeenCalledOnce();
  });

  it("names the way back to the app that started the sign-up, and no other address", async () => {
    const authorize = "/api/auth/mcp/authorize?client_id=abc&prompt=consent";
    const back = buildInteractor(null, { ...newSignup, callbackURL: authorize });
    const elsewhere = buildInteractor(null, { ...newSignup, callbackURL: "/auth/invitation?intent=signed.intent" });

    await expect(back.interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: true, next: authorize });
    await expect(elsewhere.interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: true });
  });

  it("checks no code for an address whose sign-up is not a fresh one, so older unconfirmed accounts cannot be guessed into", async () => {
    const { interactor, verifyEmailCode, isFreshPendingSignup } = buildInteractor(null, newSignup);
    isFreshPendingSignup.mockResolvedValue(false);

    await expect(interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: false, error: "invalid" });
    expect(verifyEmailCode).not.toHaveBeenCalled();
  });

  it("keeps the pending sign-up when its code is wrong", async () => {
    const { interactor, verifyEmailCode, forgetPendingSignup } = buildInteractor(null, newSignup);
    verifyEmailCode.mockResolvedValue({ ok: false, error: "invalid" });

    await expect(interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: false, error: "invalid" });
    expect(forgetPendingSignup).not.toHaveBeenCalled();
  });

  it("accepts a pasted code with spaces or dashes", async () => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com" });

    await interactor.invoke({ code: " 123-456 " });

    expect(verifyEmailCode).toHaveBeenCalledExactlyOnceWith("owner@example.com", "123456");
  });

  it.each(["12345", "abcdef", "", "12 34"])("rejects %j without spending an attempt", async (code) => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com" });

    await expect(interactor.invoke({ code })).resolves.toEqual({ ok: false, error: "invalid" });
    expect(verifyEmailCode).not.toHaveBeenCalled();
  });

  it("rejects a value that is not text", async () => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com" });

    await expect(interactor.invoke({ code: 123456 } as unknown as { code: string })).resolves.toEqual({
      ok: false,
      error: "invalid",
    });
    expect(verifyEmailCode).not.toHaveBeenCalled();
  });

  it("treats an already confirmed address as done", async () => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com", emailVerified: true });

    await expect(interactor.invoke({ code: "000000" })).resolves.toEqual({ ok: true });
    expect(verifyEmailCode).not.toHaveBeenCalled();
  });

  it.each(["invalid", "expired", "tooManyAttempts"] as const)("passes the %s outcome through", async (error) => {
    const { interactor, verifyEmailCode } = buildInteractor({ email: "owner@example.com" });
    verifyEmailCode.mockResolvedValue({ ok: false, error });

    await expect(interactor.invoke({ code: "123456" })).resolves.toEqual({ ok: false, error });
  });
});
