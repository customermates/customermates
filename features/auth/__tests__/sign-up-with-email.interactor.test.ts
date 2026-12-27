import type { AuthService } from "../auth.service";
import type * as EnvModule from "@/env";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getLocale: vi.fn().mockResolvedValue("en"),
  getTranslations: vi.fn().mockResolvedValue(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const appMode = vi.hoisted(() => ({ value: "self-hosted" }));

vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    env: {
      ...actual.env,
      get APP_MODE() {
        return appMode.value;
      },
    },
  };
});

import { SignUpWithEmailInteractor } from "../sign-up-with-email.interactor";

const onboardingIntentService = { resolve: vi.fn() };

function authServiceMock(args: { error?: string; existing?: boolean } = {}) {
  return {
    registerWithEmail: vi
      .fn()
      .mockResolvedValue(args.error ? { ok: false, error: args.error } : { ok: true, user: { id: "signed-up-user" } }),
    authUserExists: vi.fn().mockResolvedValue(!args.existing),
    requestMagicLink: vi.fn().mockResolvedValue({ ok: true }),
    rememberPendingSignup: vi.fn().mockResolvedValue(undefined),
    isEmailPendingVerification: vi.fn(),
    writesCodesToTheLog: vi.fn().mockReturnValue(false),
  };
}

function loginsMock() {
  return {
    deleteUnconfirmedPasswordLoginUnscoped: vi.fn().mockResolvedValue(undefined),
    recordSignupAttributionUnscoped: vi.fn().mockResolvedValue(undefined),
  };
}

function buildInteractor(args: { error?: string; existing?: boolean } = {}) {
  const authService = authServiceMock(args);
  const logins = loginsMock();
  const interactor = new SignUpWithEmailInteractor(
    authService as unknown as AuthService,
    onboardingIntentService as never,
    logins,
  );
  return { interactor, ...authService, ...logins };
}

const signUpData = {
  email: "stuck.user@gmail.com",
  password: "CorrectHorse123!",
};

beforeEach(() => {
  vi.clearAllMocks();
  appMode.value = "self-hosted";
});

describe("SignUpWithEmailInteractor for a new account", () => {
  it("registers with the password, so better-auth mails the code, and opens the code page for this browser", async () => {
    const { interactor, registerWithEmail, rememberPendingSignup, requestMagicLink } = buildInteractor();

    await expect(interactor.invoke(signUpData)).resolves.toEqual({ redirect: "/auth/verify-email" });
    expect(registerWithEmail).toHaveBeenCalledExactlyOnceWith({
      email: signUpData.email,
      name: signUpData.email,
      password: signUpData.password,
      callbackURL: undefined,
    });
    expect(rememberPendingSignup).toHaveBeenCalledExactlyOnceWith({
      email: signUpData.email,
      authUserId: "signed-up-user",
    });
    expect(requestMagicLink).not.toHaveBeenCalled();
  });

  it("takes the way back along to the page for the code and into the pending sign-up", async () => {
    const { interactor, rememberPendingSignup } = buildInteractor();

    await expect(interactor.invoke({ ...signUpData, callbackURL: "/connect-agent" })).resolves.toEqual({
      redirect: "/auth/verify-email?callbackURL=%2Fconnect-agent",
    });
    expect(rememberPendingSignup).toHaveBeenCalledWith(expect.objectContaining({ callbackURL: "/connect-agent" }));
  });

  it("clears an unconfirmed login first only where codes are written to the log", async () => {
    const mailed = buildInteractor();
    const logged = buildInteractor();
    logged.writesCodesToTheLog.mockReturnValue(true);

    await mailed.interactor.invoke(signUpData);
    await logged.interactor.invoke(signUpData);

    expect(mailed.deleteUnconfirmedPasswordLoginUnscoped).not.toHaveBeenCalled();
    expect(logged.deleteUnconfirmedPasswordLoginUnscoped).toHaveBeenCalledExactlyOnceWith(signUpData.email);
    expect(logged.deleteUnconfirmedPasswordLoginUnscoped).toHaveBeenCalledBefore(logged.registerWithEmail);
  });

  it("refuses a temporary email address in the cloud before an account exists", async () => {
    appMode.value = "cloud";
    const { interactor, registerWithEmail } = buildInteractor();

    const result = await interactor.invoke({ ...signUpData, email: "trial@mailinator.com" });

    expect(result).toMatchObject({ ok: false });
    expect((result as { error: { issues: { path: string[]; message: string }[] } }).error.issues).toEqual([
      expect.objectContaining({ path: ["email"], message: "Common.errors.disposableEmail" }),
    ]);
    expect(registerWithEmail).not.toHaveBeenCalled();
  });

  it("keeps self-hosted sign-ups open to any address", async () => {
    const { interactor, registerWithEmail } = buildInteractor();

    await interactor.invoke({ ...signUpData, email: "trial@mailinator.com" });

    expect(registerWithEmail).toHaveBeenCalledOnce();
  });

  it("refuses a password that contains the address", async () => {
    const { interactor, registerWithEmail } = buildInteractor();

    const result = await interactor.invoke({ ...signUpData, password: "Stuck.User@gmail.com1" });

    expect(result).toMatchObject({ ok: false });
    expect(registerWithEmail).not.toHaveBeenCalled();
  });
});

describe("SignUpWithEmailInteractor when the address already has an account", () => {
  it("answers exactly as for a new address and mails the owner a sign-in link instead of a code", async () => {
    const created = buildInteractor();
    const taken = buildInteractor({ existing: true });

    const forNew = await created.interactor.invoke(signUpData);
    const forTaken = await taken.interactor.invoke(signUpData);

    expect(forTaken).toEqual(forNew);
    expect(taken.rememberPendingSignup.mock.calls).toEqual(created.rememberPendingSignup.mock.calls);
    expect(taken.requestMagicLink).toHaveBeenCalledExactlyOnceWith({ email: signUpData.email, callbackURL: undefined });
    expect(taken.isEmailPendingVerification).not.toHaveBeenCalled();
  });

  it("carries an invitation along to the code page and into the sign-in link", async () => {
    onboardingIntentService.resolve.mockResolvedValue({ intent: "signed.intent", status: "valid", type: "invitation" });
    const { interactor, requestMagicLink, rememberPendingSignup } = buildInteractor({ existing: true });

    await expect(interactor.invoke({ ...signUpData, onboardingIntent: "signed.intent" })).resolves.toEqual({
      redirect: "/auth/verify-email?intent=signed.intent",
    });
    expect(requestMagicLink).toHaveBeenCalledExactlyOnceWith({
      email: signUpData.email,
      callbackURL: "/auth/invitation?intent=signed.intent",
    });
    expect(rememberPendingSignup).toHaveBeenCalledExactlyOnceWith({
      email: signUpData.email,
      authUserId: "signed-up-user",
      callbackURL: "/auth/invitation?intent=signed.intent",
    });
  });

  it("answers the same when the sign-in link cannot be sent", async () => {
    const { interactor, requestMagicLink } = buildInteractor({ existing: true });
    requestMagicLink.mockRejectedValue(new Error("mail provider down"));

    await expect(interactor.invoke(signUpData)).resolves.toEqual({ redirect: "/auth/verify-email" });
  });

  it("does not divert any other registration failure", async () => {
    const { interactor, rememberPendingSignup } = buildInteractor({ error: "generic" });

    const result = await interactor.invoke(signUpData);

    expect(result).toMatchObject({ ok: false });
    expect(rememberPendingSignup).not.toHaveBeenCalled();
  });
});

describe("SignUpWithEmailInteractor and the last page before signup", () => {
  function withRepo(args: { error?: string; existing?: boolean; failToRecord?: boolean }) {
    const recordSignupAttributionUnscoped = vi
      .fn()
      .mockImplementation(() => (args.failToRecord ? Promise.reject(new Error("down")) : Promise.resolve()));
    const authService = authServiceMock(args);
    const interactor = new SignUpWithEmailInteractor(
      authService as unknown as AuthService,
      onboardingIntentService as never,
      { ...loginsMock(), recordSignupAttributionUnscoped },
    );
    return { interactor, recordSignupAttributionUnscoped, registerWithEmail: authService.registerWithEmail };
  }

  it("keeps the page on the new login so the company can take it at creation", async () => {
    const { interactor, recordSignupAttributionUnscoped, registerWithEmail } = withRepo({});

    await expect(interactor.invoke({ ...signUpData, signupLastPage: "/en/for/law-firms" })).resolves.toEqual({
      redirect: "/auth/verify-email",
    });
    expect(recordSignupAttributionUnscoped).toHaveBeenCalledExactlyOnceWith("signed-up-user", {
      lastPage: "/en/for/law-firms",
      campaign: undefined,
    });
    expect(registerWithEmail.mock.calls[0]?.[0]).not.toHaveProperty("signupLastPage");
  });

  it("keeps the page and the campaign together in one record", async () => {
    const { interactor, recordSignupAttributionUnscoped } = withRepo({});
    const campaign = JSON.stringify({ source: "google", medium: "cpc", campaign: null, content: null, term: null });

    await interactor.invoke({ ...signUpData, signupLastPage: "/en/pricing", signupCampaign: campaign });

    expect(recordSignupAttributionUnscoped).toHaveBeenCalledExactlyOnceWith("signed-up-user", {
      lastPage: "/en/pricing",
      campaign,
    });
  });

  it("records nothing without a page or campaign, when the registration failed, or for an existing account", async () => {
    const withoutPage = withRepo({});
    await withoutPage.interactor.invoke(signUpData);
    expect(withoutPage.recordSignupAttributionUnscoped).not.toHaveBeenCalled();

    const failed = withRepo({ error: "generic" });
    await failed.interactor.invoke({ ...signUpData, signupLastPage: "/en/pricing" });
    expect(failed.recordSignupAttributionUnscoped).not.toHaveBeenCalled();

    const existing = withRepo({ existing: true });
    await existing.interactor.invoke({ ...signUpData, signupLastPage: "/en/pricing" });
    expect(existing.recordSignupAttributionUnscoped).not.toHaveBeenCalled();
  });

  it("rejects a page that is not a plain same-site path before registering", async () => {
    const { interactor, registerWithEmail } = withRepo({});

    const result = await interactor.invoke({ ...signUpData, signupLastPage: "https://evil.example/?token=1" });

    expect(result).toMatchObject({ ok: false });
    expect(registerWithEmail).not.toHaveBeenCalled();
  });

  it("never fails the signup when the page cannot be stored", async () => {
    const { interactor } = withRepo({ failToRecord: true });

    await expect(interactor.invoke({ ...signUpData, signupLastPage: "/en/pricing" })).resolves.toEqual({
      redirect: "/auth/verify-email",
    });
  });
});
