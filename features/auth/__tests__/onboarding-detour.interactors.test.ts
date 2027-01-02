import type { AuthService } from "../auth.service";

import { APIError, BASE_ERROR_CODES } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getLocale: vi.fn().mockResolvedValue("en"),
  getTranslations: vi.fn().mockResolvedValue(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { RequestPasswordResetInteractor } from "../request-password-reset.interactor";
import { ResetPasswordInteractor } from "../reset-password.interactor";
import { SignOutInteractor } from "../sign-out.interactor";
import { SignUpWithEmailInteractor } from "../sign-up-with-email.interactor";

const invitation = {
  companyId: "company-a",
  expiresAt: new Date("2099-01-01T00:00:00.000Z"),
  intent: "signed.intent",
  inviterName: "Invite Admin",
  source: "explicit",
  status: "valid",
  token: "invite-a",
  type: "invitation",
} as const;

describe("onboarding authentication detours", () => {
  const onboardingIntentService = { resolve: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    onboardingIntentService.resolve.mockResolvedValue(invitation);
  });

  it("derives the intent-preserving reset destination after validation", async () => {
    const requestPasswordReset = vi.fn().mockResolvedValue(undefined);
    const interactor = new RequestPasswordResetInteractor(
      { requestPasswordReset } as unknown as AuthService,
      onboardingIntentService as never,
    );
    const data = {
      email: "invited@example.com",
      confirmEmail: "invited@example.com",
      onboardingIntent: invitation.intent,
    };

    await expect(interactor.invoke(data)).resolves.toEqual({ ok: true, data });
    expect(requestPasswordReset).toHaveBeenCalledWith(
      "invited@example.com",
      "/auth/reset-password?intent=signed.intent",
    );
  });

  it.each([null, undefined])("returns validation failures for missing form data %j", async (data) => {
    const auth = {
      registerWithEmail: vi.fn(),
      requestPasswordReset: vi.fn(),
      resetPassword: vi.fn(),
    };
    const interactors = [
      new SignUpWithEmailInteractor(auth as never, onboardingIntentService as never, {} as never),
      new RequestPasswordResetInteractor(auth as never, onboardingIntentService as never),
      new ResetPasswordInteractor(auth as never, onboardingIntentService as never),
    ];
    for (const interactor of interactors)
      await expect(interactor.invoke(data as never)).resolves.toMatchObject({ ok: false });
    expect(onboardingIntentService.resolve).not.toHaveBeenCalled();
    for (const method of Object.values(auth)) expect(method).not.toHaveBeenCalled();
  });

  it("derives both reset-password continuations from the validated intent", async () => {
    const resetPassword = vi.fn().mockRejectedValue(APIError.from("BAD_REQUEST", BASE_ERROR_CODES.INVALID_TOKEN));
    const interactor = new ResetPasswordInteractor(
      { resetPassword } as unknown as AuthService,
      onboardingIntentService as never,
    );
    const data = { confirmPassword: "ValidPass1!", password: "ValidPass1!", token: "reset-token" };

    await expect(interactor.invoke({ ...data, onboardingIntent: invitation.intent })).resolves.toEqual({
      redirect: "/auth/forgot-password?info=RESET_LINK_INVALID&intent=signed.intent",
    });
  });

  it("ignores an invalid intent for password recovery", async () => {
    onboardingIntentService.resolve.mockResolvedValue({
      errorMessage: "onboardingSessionExpired",
      source: "explicit",
      status: "invalid",
    });
    const requestPasswordReset = vi.fn().mockResolvedValue(undefined);
    const interactor = new RequestPasswordResetInteractor(
      { requestPasswordReset } as unknown as AuthService,
      onboardingIntentService as never,
    );

    await interactor.invoke({
      confirmEmail: "invited@example.com",
      email: "invited@example.com",
      onboardingIntent: "expired.intent",
    });

    expect(requestPasswordReset).toHaveBeenCalledWith("invited@example.com", undefined);
  });

  it("accepts only invitation intent on account signup", async () => {
    const registerWithEmail = vi.fn().mockResolvedValue({ ok: true, user: { id: "invited-user" } });
    const interactor = new SignUpWithEmailInteractor(
      {
        registerWithEmail,
        authUserExists: vi.fn().mockResolvedValue(true),
        rememberPendingSignup: vi.fn().mockResolvedValue(undefined),
        writesCodesToTheLog: vi.fn().mockReturnValue(false),
      } as unknown as AuthService,
      onboardingIntentService as never,
      {} as never,
    );
    const data = { email: "invited@example.com", password: "ValidPass1!" };

    await expect(interactor.invoke({ ...data, onboardingIntent: invitation.intent })).resolves.toEqual({
      redirect: "/auth/verify-email?intent=signed.intent",
    });
    expect(registerWithEmail).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: "/auth/invitation?intent=signed.intent" }),
    );

    onboardingIntentService.resolve.mockResolvedValue({
      authUserId: "auth-user-one",
      intent: "signed.create",
      source: "explicit",
      status: "valid",
      type: "createCompany",
    });
    await expect(interactor.invoke({ ...data, onboardingIntent: "signed.create" })).resolves.toEqual({
      redirect: "/auth/error?type=invalidOnboardingIntent",
    });
    expect(registerWithEmail).toHaveBeenCalledOnce();
  });

  it("clears invitation state and signs out before returning the validated destination", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    const clear = vi.fn().mockResolvedValue(undefined);
    const interactor = new SignOutInteractor(
      { signOut } as unknown as AuthService,
      onboardingIntentService as never,
      { clear } as never,
    );

    await expect(interactor.invoke({ onboardingIntent: invitation.intent })).resolves.toEqual({
      redirect: "/auth/signup?intent=signed.intent",
    });
    expect(clear).toHaveBeenCalledOnce();
    expect(signOut).toHaveBeenCalledOnce();
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(signOut.mock.invocationCallOrder[0]);
  });

  it("signs out and leads through the sign-in back to the page the person came from", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    const clear = vi.fn().mockResolvedValue(undefined);
    const interactor = new SignOutInteractor(
      { signOut } as unknown as AuthService,
      onboardingIntentService as never,
      { clear } as never,
    );

    await expect(interactor.invoke({ wayBack: "/en/w/acme/settings/profile" })).resolves.toEqual({
      redirect: `/auth/signin?callbackURL=${encodeURIComponent("/en/w/acme/settings/profile")}`,
    });
    expect(onboardingIntentService.resolve).not.toHaveBeenCalled();
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(signOut.mock.invocationCallOrder[0]);
  });

  it("signs out without carrying a company-creation intent to another account", async () => {
    onboardingIntentService.resolve.mockResolvedValue({
      authUserId: "auth-user-one",
      intent: "signed.create",
      source: "explicit",
      status: "valid",
      type: "createCompany",
    });
    const signOut = vi.fn().mockResolvedValue(undefined);
    const clear = vi.fn().mockResolvedValue(undefined);
    const interactor = new SignOutInteractor(
      { signOut } as unknown as AuthService,
      onboardingIntentService as never,
      { clear } as never,
    );

    await expect(interactor.invoke({ onboardingIntent: "signed.create" })).resolves.toEqual({ redirect: "/" });
    expect(clear).toHaveBeenCalledOnce();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("signs out normally when an explicit onboarding intent resolves as absent", async () => {
    onboardingIntentService.resolve.mockResolvedValue({ status: "absent" });
    const signOut = vi.fn().mockResolvedValue(undefined);
    const clear = vi.fn().mockResolvedValue(undefined);
    const interactor = new SignOutInteractor(
      { signOut } as unknown as AuthService,
      onboardingIntentService as never,
      { clear } as never,
    );

    await expect(interactor.invoke({ onboardingIntent: "" })).resolves.toEqual({ redirect: "/" });
    expect(clear).toHaveBeenCalledOnce();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("still signs out when the invitation intent is invalid", async () => {
    onboardingIntentService.resolve.mockResolvedValue({
      errorMessage: "invalidOnboardingIntent",
      source: "explicit",
      status: "invalid",
    });
    const signOut = vi.fn().mockResolvedValue(undefined);
    const clear = vi.fn().mockResolvedValue(undefined);
    const interactor = new SignOutInteractor(
      { signOut } as unknown as AuthService,
      onboardingIntentService as never,
      { clear } as never,
    );

    await expect(interactor.invoke({ onboardingIntent: "tampered" })).resolves.toEqual({
      redirect: "/auth/error?type=invalidOnboardingIntent",
    });
    expect(signOut).toHaveBeenCalledOnce();
  });
});
