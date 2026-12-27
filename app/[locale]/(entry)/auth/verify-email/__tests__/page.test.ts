import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAccountState: vi.fn(),
  resolveRequestAccountState: vi.fn(),
  resolveOnboardingIntent: vi.fn(),
  pendingSignup: vi.fn(),
  writesCodesToTheLog: vi.fn(),
}));

vi.mock("@/core/di", () => ({
  getAuthService: () => ({ writesCodesToTheLog: mocks.writesCodesToTheLog }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn().mockResolvedValue("en") }));
vi.mock("@/features/auth/next/require", () => ({ requireAccountState: mocks.requireAccountState }));
vi.mock("@/features/auth/next/resolve-account-state", () => ({
  resolveRequestAccountState: mocks.resolveRequestAccountState,
}));
vi.mock("@/features/company/next/onboarding-intent", () => ({
  resolveOnboardingIntent: mocks.resolveOnboardingIntent,
}));
vi.mock("@/components/shared/centered-card-page", () => ({ CenteredCardPage: "centered-card-page" }));
vi.mock("@/features/auth/pending-signup", () => ({ pendingSignup: mocks.pendingSignup }));
vi.mock("../verify-email-card", () => ({ VerifyEmailCard: "verify-email-card" }));

import VerifyEmailPage from "../page";

describe("VerifyEmailPage onboarding intent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pendingSignup.mockResolvedValue(null);
    mocks.writesCodesToTheLog.mockReturnValue(false);
    mocks.resolveRequestAccountState.mockResolvedValue({ sessionUser: null, emailVerified: null });
  });

  const invitationIntent = {
    companyId: "company-a",
    expiresAt: new Date("2099-01-01T00:00:00.000Z"),
    intent: "signed.intent",
    inviterName: "Invite Admin",
    source: "explicit",
    status: "valid",
    token: "invite-a",
    type: "invitation",
  } as const;

  it("asks an unconfirmed login with its own workspace for the code before it joins an invitation", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue(invitationIntent);
    mocks.resolveRequestAccountState.mockResolvedValue({
      emailVerified: false,
      sessionUser: { email: "microsoft@example.com", id: "auth-user" },
      state: "allowed",
    });

    const page = await VerifyEmailPage({ searchParams: Promise.resolve({ intent: "signed.intent" }) });

    expect(page.props.children.props).toEqual({
      codeInServerLog: false,
      email: "microsoft@example.com",
      inviterName: "Invite Admin",
      onboardingIntent: "signed.intent",
      pendingSignup: false,
      retiredLink: false,
    });
    expect(mocks.requireAccountState).not.toHaveBeenCalled();
  });

  it("sends a confirmed login back to the invitation, whatever workspaces it already has", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue(invitationIntent);
    mocks.resolveRequestAccountState.mockResolvedValue({
      emailVerified: true,
      sessionUser: { email: "microsoft@example.com", id: "auth-user" },
      state: "allowed",
    });

    await expect(VerifyEmailPage({ searchParams: Promise.resolve({ intent: "signed.intent" }) })).rejects.toThrow(
      "REDIRECT:/en/auth/invitation?intent=signed.intent",
    );
  });

  it("offers the code field to the signed-out browser that just signed up, with or without an invitation", async () => {
    mocks.pendingSignup.mockResolvedValue({ email: "new@example.com", authUserId: "new-user" });
    mocks.resolveOnboardingIntent.mockResolvedValue({
      companyId: "company-a",
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      intent: "signed.intent",
      inviterName: "Invite Admin",
      source: "explicit",
      status: "valid",
      token: "invite-a",
      type: "invitation",
    });
    mocks.requireAccountState.mockResolvedValue({ state: "unauthenticated" });

    const page = await VerifyEmailPage({ searchParams: Promise.resolve({ intent: "signed.intent" }) });

    expect(mocks.requireAccountState).toHaveBeenCalledWith(
      ["overdueVerification", "unregistered", "unauthenticated"],
      "/",
      expect.anything(),
    );
    expect(page.props.children.props).toMatchObject({ email: "new@example.com", pendingSignup: true });
  });

  it("sends the visitor to the app log for the code on a server that sends no email", async () => {
    mocks.writesCodesToTheLog.mockReturnValue(true);
    mocks.pendingSignup.mockResolvedValue({
      email: "first@example.com",
      authUserId: "first-user",
      callbackURL: "/connect-agent",
    });
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({ sessionUser: null, state: "unauthenticated" });

    const page = await VerifyEmailPage({ searchParams: Promise.resolve({}) });

    expect(page.props.children.props).toMatchObject({
      codeInServerLog: true,
      email: "first@example.com",
      wayBack: "/connect-agent",
    });
  });

  it("keeps the way back from the address once the sign-up of this browser is forgotten", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({ sessionUser: null, state: "unauthenticated" });
    const cardFor = async (callbackURL: string) =>
      (await VerifyEmailPage({ searchParams: Promise.resolve({ callbackURL }) })).props.children.props;

    expect(await cardFor("/connect-agent")).toMatchObject({ pendingSignup: false, wayBack: "/connect-agent" });
    expect((await cardFor("https://example.com")).wayBack).toBeUndefined();
  });

  it("preserves an invitation when the session expires before the page loads", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({
      companyId: "company-a",
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      intent: "signed.intent",
      inviterName: "Invite Admin",
      source: "explicit",
      status: "valid",
      token: "invite-a",
      type: "invitation",
    });
    mocks.requireAccountState.mockImplementation((_expected, _fallback, redirects) => {
      throw new Error(`REDIRECT:${redirects.unauthenticated}`);
    });

    await expect(VerifyEmailPage({ searchParams: Promise.resolve({ intent: "signed.intent" }) })).rejects.toThrow(
      "REDIRECT:/auth/signin?intent=signed.intent",
    );
    expect(mocks.resolveOnboardingIntent).toHaveBeenCalledWith("signed.intent");
    expect(mocks.requireAccountState).toHaveBeenCalledWith(
      ["overdueVerification", "unregistered"],
      "/",
      expect.objectContaining({ unauthenticated: "/auth/signin?intent=signed.intent" }),
    );
  });

  it("lets an overdue account verify when an onboarding intent is invalid", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({
      errorMessage: "onboardingSessionExpired",
      source: "explicit",
      status: "invalid",
    });
    mocks.requireAccountState.mockResolvedValue({
      sessionUser: { email: "invited@example.com", id: "auth-user" },
      state: "overdueVerification",
    });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({ intent: "expired.intent" }) });
    const card = result.props.children;

    expect(card.props).toMatchObject({ email: "invited@example.com" });
    expect(card.props.inviterName).toBeUndefined();
    expect(card.props.onboardingIntent).toBeUndefined();
  });

  it("lets an unverified account still inside onboarding request a confirmation code", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({
      emailVerified: false,
      sessionUser: { email: "setting-up@example.com", id: "auth-user" },
      state: "unregistered",
    });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({}) });

    expect(result.props.children.props).toMatchObject({ email: "setting-up@example.com" });
  });

  it("sends a verified account back to onboarding rather than the verification card", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({
      emailVerified: true,
      sessionUser: { email: "done@example.com", id: "auth-user" },
      state: "unregistered",
    });

    await expect(VerifyEmailPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/en/onboarding");
  });

  it("tells a signed-out visitor who opened an old confirmation link to sign in for a code", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({ sessionUser: null, state: "unauthenticated" });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({ link: "retired" }) });

    expect(result.props.children.props).toMatchObject({ email: undefined, retiredLink: true });
  });

  it("offers the code field to a signed-in account that opened an old confirmation link", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({
      sessionUser: { email: "overdue@example.com", id: "auth-user" },
      state: "overdueVerification",
    });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({ link: "retired" }) });

    expect(result.props.children.props).toMatchObject({ email: "overdue@example.com", retiredLink: true });
  });

  it("ignores the success flag an old link used to add, so nothing claims the address was confirmed", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({ sessionUser: null, state: "unauthenticated" });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({ verified: "1" }) });

    expect(result.props.children.props).toEqual({
      codeInServerLog: false,
      email: undefined,
      inviterName: undefined,
      onboardingIntent: undefined,
      pendingSignup: false,
      retiredLink: false,
    });
  });

  it("shows a signed-out visitor how to continue when no intent is in play", async () => {
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
    mocks.requireAccountState.mockResolvedValue({ sessionUser: null, state: "unauthenticated" });

    const result = await VerifyEmailPage({ searchParams: Promise.resolve({}) });
    const card = result.props.children;

    expect(mocks.requireAccountState).toHaveBeenCalledWith(
      ["overdueVerification", "unregistered", "unauthenticated"],
      "/",
      undefined,
    );
    expect(card.props).toMatchObject({ email: undefined, retiredLink: false });
  });
});
