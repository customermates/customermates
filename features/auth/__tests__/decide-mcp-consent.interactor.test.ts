import { beforeEach, describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { CustomErrorCode } from "@/core/validation/validation.types";
import { interactorFailureCodes, interactorFailureStatus } from "@/core/validation/validation.utils";
import { unwindFailure } from "@/core/validation/failure-unwind";
import { currentLegalDocumentVersions } from "@/constants/legal-documents";

import { DecideMcpConsentInteractor } from "../decide-mcp-consent.interactor";
import { ACCOUNT_STATES } from "../account-state";

const COMPANY_A = "00000000-0000-4000-8000-00000000000a";
const COMPANY_B = "00000000-0000-4000-8000-00000000000b";
const sessionUser = { id: "login-1", email: "owner@example.com" };
const adminRole = { isSystemRole: true, permissions: [] };
const consent = { consentCode: "consent-code", accept: true };

function workspace(companyId: string, unavailableReason: string | null = null) {
  return { companyId, name: companyId, roleName: "Admin", isCurrent: false, unavailableReason, inactiveReason: null };
}

describe("DecideMcpConsentInteractor", () => {
  let authService: { decideMcpConsent: ReturnType<typeof vi.fn>; getMcpConsentWorkspace: ReturnType<typeof vi.fn> };
  let routeGuardService: {
    resolveAccountState: ReturnType<typeof vi.fn>;
    resolveMembershipForConsent: ReturnType<typeof vi.fn>;
  };
  let consentAccount: { invoke: ReturnType<typeof vi.fn> };
  let legal: { recordAccountLegalVersionsUnscoped: ReturnType<typeof vi.fn> };

  function account(workspaces: ReturnType<typeof workspace>[], termsRequired = false, termsOffered = termsRequired) {
    consentAccount.invoke.mockResolvedValue({ ok: true, data: { workspaces, termsOffered, termsRequired } });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (MOCK_ENV_MODULE.env as { APP_MODE: "cloud" | "demo" | "self-hosted" }).APP_MODE = "self-hosted";
    authService = {
      decideMcpConsent: vi.fn().mockResolvedValue({ redirectURI: "https://client.example/callback" }),
      getMcpConsentWorkspace: vi.fn().mockResolvedValue(null),
    };
    routeGuardService = {
      resolveAccountState: vi.fn().mockResolvedValue({ state: "allowed", sessionUser }),
      resolveMembershipForConsent: vi.fn().mockResolvedValue(null),
    };
    consentAccount = { invoke: vi.fn() };
    legal = { recordAccountLegalVersionsUnscoped: vi.fn().mockResolvedValue(undefined) };
    account([workspace(COMPANY_A)]);
  });

  function createInteractor() {
    return new DecideMcpConsentInteractor(
      authService as never,
      routeGuardService as never,
      consentAccount as never,
      legal as never,
    );
  }

  it("binds the only usable workspace as the token's default workspace", async () => {
    await expect(createInteractor().invoke(consent)).resolves.toEqual({
      ok: true,
      data: { redirectURI: "https://client.example/callback" },
    });

    expect(authService.decideMcpConsent).toHaveBeenCalledWith({ ...consent, companyId: COMPANY_A, accountWide: true });
  });

  it("approves the whole account without a default when several workspaces are usable", async () => {
    account([workspace(COMPANY_A), workspace(COMPANY_B), workspace("waiting", "pending")]);

    await createInteractor().invoke(consent);

    expect(authService.decideMcpConsent).toHaveBeenCalledWith({ ...consent, companyId: null, accountWide: true });
  });

  it("lets an account without any workspace authorize once it accepted the terms, and records the acceptance", async () => {
    routeGuardService.resolveAccountState.mockResolvedValue({ state: "unregistered", sessionUser });
    account([], true);

    await createInteractor().invoke({ ...consent, acceptTerms: true });

    expect(legal.recordAccountLegalVersionsUnscoped).toHaveBeenCalledWith("login-1", currentLegalDocumentVersions());
    expect(authService.decideMcpConsent).toHaveBeenCalledWith({ ...consent, companyId: null, accountWide: true });
  });

  it("refuses an approval without the required terms and records nothing", async () => {
    routeGuardService.resolveAccountState.mockResolvedValue({ state: "unregistered", sessionUser });
    account([], true);

    const result = await createInteractor().invoke(consent);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(interactorFailureCodes(result.error)).toEqual([CustomErrorCode.termsNotAgreed]);
    expect(legal.recordAccountLegalVersionsUnscoped).not.toHaveBeenCalled();
    expect(authService.decideMcpConsent).not.toHaveBeenCalled();
  });

  it("binds an approval in the demo to the visitor's browser session, so other visitors never see the app", async () => {
    const { env } = await import("@/env");
    const mode = env.APP_MODE;
    Object.assign(env, { APP_MODE: "demo" });
    try {
      account([workspace(COMPANY_A)]);
      Object.assign(authService, {
        getInteractiveSession: vi.fn().mockResolvedValue({ session: { id: "browser-session-1" }, user: sessionUser }),
      });

      await createInteractor().invoke(consent);

      expect(authService.decideMcpConsent).toHaveBeenCalledWith({
        ...consent,
        companyId: COMPANY_A,
        accountWide: true,
        visitorSessionId: "browser-session-1",
      });
    } finally {
      Object.assign(env, { APP_MODE: mode });
    }
  });

  it("records optional terms of an account with workspaces only when they were ticked", async () => {
    account([workspace(COMPANY_A)], false, true);

    await createInteractor().invoke(consent);
    expect(legal.recordAccountLegalVersionsUnscoped).not.toHaveBeenCalled();
    expect(authService.decideMcpConsent).toHaveBeenCalledWith({ ...consent, companyId: COMPANY_A, accountWide: true });

    await createInteractor().invoke({ ...consent, acceptTerms: true });
    expect(legal.recordAccountLegalVersionsUnscoped).toHaveBeenCalledWith("login-1", currentLegalDocumentVersions());
  });

  it("lets a denial through without the terms", async () => {
    account([], true);

    await createInteractor().invoke({ ...consent, accept: false });

    expect(authService.decideMcpConsent).toHaveBeenCalledWith({
      ...consent,
      accept: false,
      companyId: null,
      accountWide: true,
    });
    expect(legal.recordAccountLegalVersionsUnscoped).not.toHaveBeenCalled();
  });

  it("turns an approval into a denial when no workspace of the account can be used", async () => {
    account([workspace(COMPANY_A, "permission"), workspace(COMPANY_B, "pending")]);

    await createInteractor().invoke(consent);

    expect(authService.decideMcpConsent).toHaveBeenCalledWith({
      ...consent,
      accept: false,
      companyId: null,
      accountWide: true,
    });
  });

  it.each([true, false])(
    "refuses the decision with a client error when the client's redirect URI cannot be used (accept: %s)",
    async (accept) => {
      authService.decideMcpConsent.mockRejectedValue(unwindFailure(CustomErrorCode.mcpRedirectUriUnusable));

      const result = await createInteractor().invoke({ ...consent, accept });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(interactorFailureCodes(result.error)).toEqual([CustomErrorCode.mcpRedirectUriUnusable]);
        expect(interactorFailureStatus(result.error)).toBe(400);
      }
    },
  );

  it("still throws an unexpected error from the decision", async () => {
    authService.decideMcpConsent.mockRejectedValue(new Error("database down"));

    await expect(createInteractor().invoke(consent)).rejects.toThrow("database down");
  });

  it.each(ACCOUNT_STATES.filter((state) => ["unauthenticated", "overdueVerification"].includes(state)))(
    "fails closed for the %s state",
    async (state) => {
      routeGuardService.resolveAccountState.mockResolvedValue({
        state,
        sessionUser: state === "unauthenticated" ? null : sessionUser,
      });

      await expect(createInteractor().invoke(consent)).resolves.toEqual({ ok: true, data: null });
      expect(authService.decideMcpConsent).not.toHaveBeenCalled();
    },
  );

  describe("older per-workspace URL", () => {
    beforeEach(() => {
      authService.getMcpConsentWorkspace.mockResolvedValue(COMPANY_B);
    });

    it("keeps the workspace of the URL as the token's workspace", async () => {
      routeGuardService.resolveMembershipForConsent.mockResolvedValue({ companyId: COMPANY_B, role: adminRole });

      await createInteractor().invoke(consent);

      expect(routeGuardService.resolveMembershipForConsent).toHaveBeenCalledWith(COMPANY_B);
      expect(authService.decideMcpConsent).toHaveBeenCalledWith({
        ...consent,
        companyId: COMPANY_B,
        accountWide: false,
      });
      expect(consentAccount.invoke).not.toHaveBeenCalled();
    });

    it.each([
      ["not a usable member", null],
      ["without API access", { companyId: COMPANY_B, role: { isSystemRole: false, permissions: [] } }],
    ])("denies the workspace of the URL for a login %s", async (_label, membership) => {
      routeGuardService.resolveMembershipForConsent.mockResolvedValue(membership);

      await createInteractor().invoke(consent);

      expect(authService.decideMcpConsent).toHaveBeenCalledWith({
        ...consent,
        accept: false,
        companyId: null,
        accountWide: false,
      });
    });
  });
});
