import { render } from "@react-email/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APIError, BASE_ERROR_CODES } from "better-auth";
import { API_KEY_ERROR_CODES } from "@better-auth/api-key";

const mocks = vi.hoisted(() => ({
  locale: "en",
  send: vi.fn(),
  createApiKey: vi.fn(),
  bindApiKeyToCompany: vi.fn().mockResolvedValue(true),
  deleteApiKeyUnscoped: vi.fn(),
  signInEmail: vi.fn(),
  signInSocial: vi.fn(),
  signUpEmail: vi.fn(),
  signOut: vi.fn(),
  deleteCookie: vi.fn(),
  verifyEmailOTP: vi.fn(),
  sendVerificationOTP: vi.fn(),
  verificationCreate: vi.fn(),
  verificationCount: vi.fn(),
  requestPasswordReset: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ delete: mocks.deleteCookie }),
  headers: () =>
    new Headers({
      host: "feat-inbox.customermates.com",
      origin: "https://feat-inbox.customermates.com",
      "x-forwarded-proto": "https",
    }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve(mocks.locale),
  getTranslations: () => Promise.resolve((key: string) => `${mocks.locale}:${key}`),
}));
vi.mock("@/features/auth/better-auth", () => ({
  bindApiKeyToCompany: mocks.bindApiKeyToCompany,
  deleteApiKeyUnscoped: mocks.deleteApiKeyUnscoped,
  auth: {
    api: {
      signInEmail: mocks.signInEmail,
      signInSocial: mocks.signInSocial,
      signUpEmail: mocks.signUpEmail,
      signOut: mocks.signOut,
      createApiKey: mocks.createApiKey,
      verifyEmailOTP: mocks.verifyEmailOTP,
      sendVerificationOTP: mocks.sendVerificationOTP,
      requestPasswordReset: mocks.requestPasswordReset,
    },
  },
}));
vi.mock("@/prisma/db", () => ({
  prisma: { authVerification: { create: mocks.verificationCreate, count: mocks.verificationCount } },
}));
vi.mock("@/core/decorators/tenant-context", () => ({
  runWithoutTenant: vi.fn(),
}));
vi.mock("@/env", () => ({
  env: {
    BASE_URL: "https://customermates-git-feat-inbox-customermates.vercel.app",
    RESEND_OPERATOR_EMAIL: "mail@example.com",
  },
}));

import { AuthService } from "@/features/auth/auth.service";
import { DEFAULT_EMAIL_LAYOUT_COPY } from "@/components/emails/base/email-layout-copy";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { env } from "@/env";

describe("AuthService", () => {
  const service = new AuthService({ send: mocks.send, isConfigured: () => true } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.send.mockResolvedValue(true);
    mocks.locale = "en";
    mocks.signInEmail.mockResolvedValue({
      user: {
        id: "user-id",
        email: "max@example.com",
        name: "Max",
        emailVerified: true,
      },
    });
    mocks.signInSocial.mockResolvedValue({
      redirect: true,
      url: "https://accounts.example.com",
    });
    mocks.createApiKey.mockResolvedValue({ id: "key-id", key: "one-time-secret" });
    vi.spyOn(service, "getSession").mockResolvedValue({ session: {}, user: {} } as never);
  });

  it("drops the session hint with the session, so a cached marketing page stops asking for the account", async () => {
    await service.signOut();

    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.deleteCookie).toHaveBeenCalledWith("app.session_hint");
  });

  it("drops the session hint even when Better Auth fails to end the session", async () => {
    mocks.signOut.mockRejectedValueOnce(new Error("session store unavailable"));

    await expect(service.signOut()).rejects.toThrow("session store unavailable");
    expect(mocks.deleteCookie).toHaveBeenCalledWith("app.session_hint");
  });

  it("lets Better Auth infer the current request origin when email sign-in has no callback", async () => {
    await service.signInWithEmail({
      email: "max@example.com",
      password: "password",
      rememberMe: true,
    });

    expect(mocks.signInEmail).toHaveBeenCalledWith({
      headers: expect.any(Headers),
      body: {
        email: "max@example.com",
        password: "password",
        rememberMe: true,
      },
    });
  });

  it("preserves an explicitly validated email callback", async () => {
    await service.signInWithEmail({
      email: "max@example.com",
      password: "password",
      rememberMe: true,
      callbackURL: "https://feat-inbox.customermates.com/en/dashboard",
    });

    expect(mocks.signInEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          callbackURL: "https://feat-inbox.customermates.com/en/dashboard",
        }),
      }),
    );
  });

  it("gives the OAuth proxy the current request origin and a safe default callback", async () => {
    await service.continueWithSocials({ provider: "google" });

    expect(mocks.signInSocial).toHaveBeenCalledWith({
      request: expect.any(Request),
      headers: expect.any(Headers),
      asResponse: false,
      body: {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/auth/signin",
      },
    });
    expect(mocks.signInSocial.mock.calls[0][0].request.url).toBe(
      "https://feat-inbox.customermates.com/api/auth/sign-in/social",
    );
  });

  it("preserves explicit social callback and error URLs", async () => {
    await service.continueWithSocials({
      provider: "microsoft",
      callbackURL: "https://feat-inbox.customermates.com/en/inbox",
      errorCallbackURL: "https://feat-inbox.customermates.com/en/auth/signin",
    });

    expect(mocks.signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.any(Request),
        body: {
          provider: "microsoft",
          callbackURL: "https://feat-inbox.customermates.com/en/inbox",
          errorCallbackURL: "https://feat-inbox.customermates.com/en/auth/signin",
        },
      }),
    );
  });

  it("constructs the confirmation code email in the request application locale, without a link", async () => {
    mocks.locale = "it";

    await service.sendVerificationCodeEmail({ to: "max@example.com", code: "482913" });

    const message = mocks.send.mock.calls[0][0];
    expect(message.subject).toBe("it:VerifyEmail.subject");
    expect(message).toMatchObject({ kind: "verification-code", subjectIsPrivate: true });
    expect(message.react.props).not.toHaveProperty("url");
    expect(message.react.props).toMatchObject({
      code: "482913",
      locale: "it",
      layoutCopy: {
        country: "Germania",
        tagline: "Il CRM source-available per seguire ogni cliente",
      },
    });
  });

  describe("confirmation code without a mail provider", () => {
    const mutableEnv = env as { APP_MODE?: string };
    const isConfigured = vi.fn();
    const logUnsentConfirmationCode = vi.fn();
    const unconfigured = new AuthService({ send: mocks.send, isConfigured, logUnsentConfirmationCode } as never);

    beforeEach(() => {
      isConfigured.mockReturnValue(false);
    });

    afterEach(() => {
      delete mutableEnv.APP_MODE;
    });

    it("writes the code to the app log on a self-hosted instance, so its operator can confirm the first account", async () => {
      mutableEnv.APP_MODE = "self-hosted";

      await expect(unconfigured.sendVerificationCodeEmail({ to: "max@example.com", code: "482913" })).resolves.toBe(
        undefined,
      );

      expect(mocks.send).not.toHaveBeenCalled();
      expect(logUnsentConfirmationCode).toHaveBeenCalledWith({ to: "max@example.com", code: "482913", minutes: 15 });
      expect(unconfigured.writesCodesToTheLog()).toBe(true);
    });

    it("never logs a code in the cloud, even without a mail provider", async () => {
      mutableEnv.APP_MODE = "cloud";
      mocks.send.mockResolvedValue(false);

      await expect(unconfigured.sendVerificationCodeEmail({ to: "max@example.com", code: "482913" })).rejects.toThrow(
        "The verification email was rejected by the mail provider",
      );
      expect(logUnsentConfirmationCode).not.toHaveBeenCalled();
      expect(unconfigured.writesCodesToTheLog()).toBe(false);
    });

    it("emails the code on a self-hosted instance with a mail provider", async () => {
      mutableEnv.APP_MODE = "self-hosted";
      isConfigured.mockReturnValue(true);

      await unconfigured.sendVerificationCodeEmail({ to: "max@example.com", code: "482913" });

      expect(mocks.send).toHaveBeenCalledTimes(1);
      expect(logUnsentConfirmationCode).not.toHaveBeenCalled();
      expect(unconfigured.writesCodesToTheLog()).toBe(false);
    });

    it.each([
      ["self-hosted", 0],
      ["cloud", 1],
    ])("tries the notice about a new account on %s %i times", async (mode, sends) => {
      mutableEnv.APP_MODE = mode;

      await unconfigured.sendNewUserNotificationEmail({ email: "max@example.com", name: "Max Example" });

      expect(mocks.send).toHaveBeenCalledTimes(sends);
    });
  });

  it("checks a confirmation code with the caller's session headers, so better-auth sees the signed-in browser", async () => {
    mocks.verifyEmailOTP.mockResolvedValue({ status: true, token: null, user: {} });

    await expect(service.verifyEmailCode("max@example.com", "482913")).resolves.toEqual({ ok: true });

    expect(mocks.verifyEmailOTP).toHaveBeenCalledExactlyOnceWith({
      headers: expect.any(Headers),
      body: { email: "max@example.com", otp: "482913" },
    });
  });

  it.each([
    ["INVALID_OTP", "BAD_REQUEST", "invalid"],
    ["OTP_EXPIRED", "BAD_REQUEST", "expired"],
    ["TOO_MANY_ATTEMPTS", "FORBIDDEN", "tooManyAttempts"],
  ] as const)("maps better-auth's %s refusal to %s", async (code, status, error) => {
    mocks.verifyEmailOTP.mockRejectedValue(new APIError(status, { code, message: code }));

    await expect(service.verifyEmailCode("max@example.com", "482913")).resolves.toEqual({ ok: false, error });
  });

  it("rethrows an unexpected failure instead of calling it a wrong code", async () => {
    const failure = new Error("database down");
    mocks.verifyEmailOTP.mockRejectedValue(failure);

    await expect(service.verifyEmailCode("max@example.com", "482913")).rejects.toBe(failure);
  });

  it("sends a confirmation code while the address is under its hourly limit", async () => {
    mocks.verificationCount.mockResolvedValue(5);

    await expect(service.sendVerificationCode("Max@Example.com")).resolves.toBe("sent");

    expect(mocks.verificationCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ identifier: "email-code-sent:max@example.com" }),
    });
    expect(mocks.sendVerificationOTP).toHaveBeenCalledExactlyOnceWith({
      body: { email: "Max@Example.com", type: "email-verification" },
    });
  });

  it("stops after five codes per address in an hour and does not replace the code already sent", async () => {
    mocks.verificationCount.mockResolvedValue(6);

    await expect(service.sendVerificationCode("max@example.com")).resolves.toBe("rateLimited");

    expect(mocks.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("answers a password reset request at the per-email limit like any other, so the form reveals nothing", async () => {
    mocks.requestPasswordReset.mockRejectedValue(
      new APIError("TOO_MANY_REQUESTS", { code: "PASSWORD_RESET_RATE_LIMITED", message: "Too many" }),
    );

    await expect(service.requestPasswordReset("max@example.com")).resolves.toBeUndefined();
    expect(mocks.requestPasswordReset).toHaveBeenCalledExactlyOnceWith({
      headers: expect.any(Headers),
      body: { email: "max@example.com", redirectTo: "/auth/reset-password" },
    });
  });

  it("rethrows any other password reset failure", async () => {
    const failure = new Error("mail provider down");
    mocks.requestPasswordReset.mockRejectedValue(failure);

    await expect(service.requestPasswordReset("max@example.com")).rejects.toBe(failure);
  });

  it("constructs reset email content in the request application locale", async () => {
    mocks.locale = "fr";

    await service.sendResetPasswordEmail({ to: "max@example.com", url: "http://localhost:4000/reset" });

    const message = mocks.send.mock.calls[0][0];
    expect(message.subject).toBe("fr:ResetPassword.subject");
    expect(message.react.props).toMatchObject({
      locale: "fr",
      layoutCopy: {
        country: "Allemagne",
        tagline: "Le CRM source-available pour relancer vos clients",
      },
    });
  });

  it("keeps operator notifications on the explicit default layout", async () => {
    mocks.locale = "it";

    await service.sendNewUserNotificationEmail({ email: "max@example.com", name: "Max Example" });

    expect(mocks.send.mock.calls[0][0].react.props).toMatchObject({
      locale: DEFAULT_LOCALE,
      layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
    });
  });

  describe("the notice about a new account", () => {
    const mutableEnv = env as { APP_MODE?: string };
    const user = { email: "jane.doe@acme.de", name: "Jane Doe" };
    const signup = {
      businessEmail: true,
      teamSize: "small" as const,
      campaign: { source: "google", medium: "cpc", campaign: "spring", content: null, term: "crm" },
      template: "client-tracker",
      lastPage: "/de/features/simple-crm",
    };

    afterEach(() => {
      delete mutableEnv.APP_MODE;
    });

    it("names in Cloud neither the person nor the address, and leads to the list of users", async () => {
      mutableEnv.APP_MODE = "cloud";
      await service.sendNewUserNotificationEmail({ ...user, provider: "google", signup });

      const notice = mocks.send.mock.calls[0][0];
      const html = await render(notice.react);
      const text = await render(notice.react, { plainText: true });

      expect(text).toContain("google");
      expect(text).toContain("/de/features/simple-crm");
      expect(html).toContain(`href="${env.BASE_URL}/dashboard?open=%2Foperator%2Fusers"`);
      for (const part of [notice.subject, html, text, JSON.stringify(notice.react.props)])
        expect(part).not.toMatch(/jane|doe|acme/iu);
      expect(notice).not.toHaveProperty("replyTo");
    });

    it("says on an own server who registered, because there is no list of all users", async () => {
      mutableEnv.APP_MODE = "self-hosted";
      await service.sendNewUserNotificationEmail(user);

      const text = await render(mocks.send.mock.calls[0][0].react, { plainText: true });

      expect(text).toContain("Jane Doe (jane.doe@acme.de)");
      expect(text).not.toContain("operator");
    });

    it.each([
      ["jane.doe@acme.de", undefined, "New User Registration"],
      ["jane.doe@acme.de", signup, "New Company Signup"],
      ["jane.doe@example.com", undefined, "Test: New User Registration"],
      ["jane.doe@example.com", signup, "Test: New Company Signup"],
    ])("marks a test account in the subject: %s", async (email, given, subject) => {
      await service.sendNewUserNotificationEmail({ ...user, email, signup: given });

      expect(mocks.send.mock.calls[0][0].subject).toBe(subject);
    });
  });

  it("forwards an absent expiration without inventing one", async () => {
    const result = await service.createApiKey({
      name: "Synthetic integration",
      expiresIn: undefined,
      companyId: "company-1",
    });

    expect(result).toEqual({ ok: true, data: { id: "key-id", key: "one-time-secret" } });
    expect(mocks.createApiKey).toHaveBeenCalledWith({
      headers: expect.any(Headers),
      body: { name: "Synthetic integration", expiresIn: undefined },
    });
  });

  it("binds a new key to the workspace it was created in", async () => {
    mocks.createApiKey.mockResolvedValueOnce({ id: "key-id", key: "one-time-secret", referenceId: "auth-user" });

    await service.createApiKey({ name: "Synthetic integration", companyId: "company-1" });

    expect(mocks.bindApiKeyToCompany).toHaveBeenCalledWith("key-id", "auth-user", "company-1");
  });

  it("removes a new key that could not be bound to its workspace", async () => {
    mocks.createApiKey.mockResolvedValueOnce({ id: "key-id", key: "one-time-secret", referenceId: "auth-user" });
    mocks.bindApiKeyToCompany.mockResolvedValueOnce(false);

    await expect(service.createApiKey({ name: "Synthetic integration", companyId: "company-1" })).rejects.toThrow(
      "API key could not be bound to its workspace",
    );
    expect(mocks.deleteApiKeyUnscoped).toHaveBeenCalledWith("key-id");
  });

  it("removes a new key whose session ended while it was written", async () => {
    vi.spyOn(service, "getSession").mockResolvedValueOnce(null);

    await expect(service.createApiKey({ name: "Synthetic integration", companyId: "company-1" })).rejects.toThrow(
      "API key could not be bound to its workspace",
    );
    expect(mocks.deleteApiKeyUnscoped).toHaveBeenCalledWith("key-id");
  });

  it.each([
    [API_KEY_ERROR_CODES.EXPIRES_IN_IS_TOO_SMALL, CustomErrorCode.apiKeyMinExpiration],
    [API_KEY_ERROR_CODES.EXPIRES_IN_IS_TOO_LARGE, CustomErrorCode.apiKeyMaxExpiration],
    [API_KEY_ERROR_CODES.INVALID_NAME_LENGTH, CustomErrorCode.apiKeyNameLength],
  ])("maps Better Auth API-key boundaries to %s", async (providerError, error) => {
    mocks.createApiKey.mockRejectedValueOnce(APIError.from("BAD_REQUEST", providerError));

    await expect(
      service.createApiKey({ name: "Synthetic integration", expiresIn: 24 * 60 * 60, companyId: "company-1" }),
    ).resolves.toEqual({
      ok: false,
      error,
    });
  });

  it.each([
    APIError.from("BAD_REQUEST", API_KEY_ERROR_CODES.INVALID_METADATA_TYPE),
    new Error("unexpected auth failure"),
  ])("rethrows an unrelated API-key creation failure", async (error) => {
    mocks.createApiKey.mockRejectedValueOnce(error);

    await expect(service.createApiKey({ name: "Synthetic integration", companyId: "company-1" })).rejects.toBe(error);
  });

  it.each([BASE_ERROR_CODES.PASSWORD_TOO_SHORT, BASE_ERROR_CODES.PASSWORD_TOO_LONG])(
    "maps the Better Auth password length boundary %s to the password rule",
    async (providerError) => {
      mocks.signUpEmail.mockRejectedValueOnce(APIError.from("BAD_REQUEST", providerError));

      await expect(
        service.registerWithEmail({ email: "max@example.com", name: "max@example.com", password: "Synthetic1!" }),
      ).resolves.toEqual({ ok: false, error: CustomErrorCode.passwordInvalid });
    },
  );
});
