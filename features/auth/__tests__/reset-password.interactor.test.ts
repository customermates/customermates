import { APIError, BASE_ERROR_CODES } from "better-auth";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/decorators/system-interactor.decorator", () => ({ SystemInteractor: (target: unknown) => target }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
  getLocale: () => Promise.resolve("en"),
}));

import { ResetPasswordInteractor } from "../reset-password.interactor";
import { PASSWORD_GUESSABLE_CODE, PASSWORD_INVALID_CODE } from "@/core/auth/password-guard";
import { isRedirect } from "@/core/auth/auth-outcome";

function invalidLinkError() {
  return APIError.from("BAD_REQUEST", BASE_ERROR_CODES.INVALID_TOKEN);
}

describe("ResetPasswordInteractor (validation flow)", () => {
  let authService: { resetPassword: ReturnType<typeof vi.fn> };
  const onboardingIntentService = { resolve: vi.fn() };
  const data = { password: "ValidPass1!", confirmPassword: "ValidPass1!", token: "tok-123" };

  beforeEach(() => {
    vi.clearAllMocks();
    authService = { resetPassword: vi.fn().mockResolvedValue(undefined) };
    onboardingIntentService.resolve.mockResolvedValue({ status: "absent" });
  });

  it("returns ok:false zod error when passwords do not match — NOT a Redirect", async () => {
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);

    const result = await interactor.invoke({
      password: "ValidPass1!",
      confirmPassword: "DifferentPass1!",
      token: "tok-123",
    });

    expect(isRedirect(result)).toBe(false);
    expect(result).toMatchObject({ ok: false });
    expect(authService.resetPassword).not.toHaveBeenCalled();

    if (!isRedirect(result) && result.ok === false) expect(result.error.issues[0]?.path).toEqual(["confirmPassword"]);
  });

  it("returns Redirect to /auth/signin on successful reset", async () => {
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);

    const result = await interactor.invoke(data);

    expect(result).toEqual({ redirect: "/auth/signin" });
    expect(authService.resetPassword).toHaveBeenCalledTimes(1);
  });

  it("returns Redirect to forgot-password when the link is invalid or used", async () => {
    authService.resetPassword.mockRejectedValueOnce(invalidLinkError());
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);

    const result = await interactor.invoke({ ...data, token: "bad-token" });

    expect(result).toEqual({ redirect: "/auth/forgot-password?info=RESET_LINK_INVALID" });
  });

  it.each([
    ["a failure of the database", new Error("Can't reach database server")],
    ["another answer of the auth library", new APIError("INTERNAL_SERVER_ERROR", { code: "FAILED_TO_UPDATE_USER" })],
  ])("passes on %s instead of calling the link invalid", async (_case, failure) => {
    authService.resetPassword.mockRejectedValueOnce(failure);
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);

    await expect(interactor.invoke(data)).rejects.toBe(failure);
  });

  it.each([
    [PASSWORD_GUESSABLE_CODE, "Common.errors.passwordGuessable"],
    [PASSWORD_INVALID_CODE, "Common.errors.passwordInvalid"],
  ])("shows a refused password (%s) at its field", async (code, message) => {
    authService.resetPassword.mockRejectedValueOnce(new APIError("BAD_REQUEST", { code }));
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);

    const result = await interactor.invoke(data);

    if (isRedirect(result) || result.ok) throw new Error("expected a failure");
    expect(result.error.issues).toMatchObject([{ path: ["password"], message }]);
  });

  it("uses intent-preserving success and error destinations", async () => {
    const interactor = new ResetPasswordInteractor(authService as never, onboardingIntentService as never);
    onboardingIntentService.resolve.mockResolvedValue({
      companyId: "company-a",
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      intent: "signed.intent",
      inviterName: "Invite Admin",
      source: "explicit",
      status: "valid",
      token: "invite-a",
      type: "invitation",
    });

    await expect(interactor.invoke({ ...data, onboardingIntent: "signed.intent" })).resolves.toEqual({
      redirect: "/auth/signin?intent=signed.intent",
    });

    authService.resetPassword.mockRejectedValueOnce(invalidLinkError());
    await expect(interactor.invoke({ ...data, onboardingIntent: "signed.intent" })).resolves.toEqual({
      redirect: "/auth/forgot-password?info=RESET_LINK_INVALID&intent=signed.intent",
    });
  });
});
