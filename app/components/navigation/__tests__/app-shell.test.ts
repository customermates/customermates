import type { ReactElement } from "react";
import type { PermissionRole } from "@/core/base/permission.service";

import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  accountState: "unauthenticated" as "unauthenticated" | "unregistered" | "allowed",
  appMode: "cloud" as "cloud" | "demo" | "self-hosted",
  cookies: [] as string[],
  cookieValues: {} as Record<string, string>,
  user: null as null | { companyId: string; role: PermissionRole },
  messages: { SignInForm: { signInTitle: "Sign in" }, Common: { actions: { save: "Save" } } },
  loaders: null as null | {
    pendingMemberCount: () => Promise<number>;
    setupProgress: () => Promise<unknown>;
    planCard: (subscription: unknown, trialDaysLeft: number | null) => Promise<unknown>;
  },
  countPendingMembers: vi.fn(),
  connectedApps: vi.fn(),
  connectedAccounts: vi.fn(),
  contactsStep: vi.fn(),
  planUsage: vi.fn(),
  planFit: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name in state.cookieValues ? { value: state.cookieValues[name] } : undefined),
      has: (name: string) => state.cookies.includes(name),
    }),
}));
vi.mock("next-intl/server", () => ({ getMessages: () => Promise.resolve(state.messages) }));
vi.mock("@/features/auth/next/resolve-account-state", () => ({
  resolveRequestAccountState: () => Promise.resolve({ state: state.accountState, user: state.user }),
}));
vi.mock("@/core/di", () => ({
  getGetOperatorConsoleVisibilityInteractor: () => ({ invoke: () => Promise.resolve(false) }),
  getCountPendingMembersInteractor: () => ({ invoke: state.countPendingMembers }),
  getGetConnectedAppsInteractor: () => ({ invoke: state.connectedApps }),
  getGetMyConnectedAccountsInteractor: () => ({ invoke: state.connectedAccounts }),
  getGetContactsStepInteractor: () => ({ invoke: state.contactsStep }),
  getGetPlanUsageInteractor: () => ({ invoke: state.planUsage }),
  getGetPlanFitInteractor: () => ({ invoke: state.planFit }),
  getGetSubscriptionInteractor: vi.fn(),
  getGetUnreadThreadCountInteractor: vi.fn(),
  getCountChannelsNeedingActionInteractor: vi.fn(),
  getAddressLookupService: () => ({ enabled: false }),
}));
vi.mock("../navigation-data", () => ({
  loadNavigationData: (_state: unknown, loaders: NonNullable<typeof state.loaders>) => {
    state.loaders = loaders;
    return Promise.resolve({
      setupProgress: null,
      subscription: null,
      trialDaysLeft: null,
      pendingMemberCount: 0,
      unreadThreadCount: 0,
      channelsNeedingActionCount: 0,
    });
  },
}));
vi.mock("@/core/observability/server", () => ({ captureException: state.captureException }));
vi.mock("@/ee/agent-chat/agent-availability", () => ({ isAgentChatAvailable: () => false }));
vi.mock("@/env", () => ({
  env: {
    get APP_MODE() {
      return state.appMode;
    },
  },
}));
vi.mock("@/app/stores/root-store.provider", () => ({ RootStoreProvider: () => null }));
vi.mock("../navigation-switch", () => ({ NavigationSwitch: () => null }));

import { AppShell } from "../app-shell";
import { FREE_PLAN_USAGE_LIMITS } from "@/core/commercial/plan-catalog";
import { EMPTY_PLAN_FIT_USAGE } from "@/core/commercial/plan-fit";
import { ForbiddenError } from "@/core/errors/app-errors";

async function renderShell() {
  return (await AppShell({ children: "page", displayLanguage: "en" })) as ReactElement<{
    locale?: string;
    messages?: unknown;
    timeZone?: string;
  }>;
}

describe("AppShell message scope", () => {
  it.each(["unauthenticated", "unregistered", "allowed"] as const)(
    "restores the full catalogue that the root layout narrows to marketing namespaces for a %s account",
    async (accountState) => {
      state.accountState = accountState;
      const shell = await renderShell();

      expect(shell.type).toBe(NextIntlClientProvider);
      expect(shell.props).toMatchObject({ locale: "en", messages: state.messages, timeZone: "UTC" });
    },
  );
});

describe("AppShell room for Mate", () => {
  async function shownBeside(user: typeof state.user, cookieValues: Record<string, string>) {
    Object.assign(state, { accountState: "allowed", cookieValues, user });
    const html = await renderShell();
    const provider = (html.props as unknown as { children: ReactElement<{ children: ReactElement[] }> }).children;
    const navigation = provider.props.children[0] as ReactElement<{ defaultAssistantOpen?: boolean }>;
    return navigation.props.defaultAssistantOpen;
  }

  afterEach(() => {
    Object.assign(state, { cookieValues: {}, user: null });
  });

  it("knows from the cookie of this workspace whether the panel was left open", async () => {
    const user = { companyId: "company-1", role: { isSystemRole: true, permissions: [] } };

    await expect(shownBeside(user, { "assistant_open_company-1": "true" })).resolves.toBe(true);
    await expect(shownBeside(user, { "assistant_open_company-1": "false" })).resolves.toBe(false);
    await expect(shownBeside(user, { "assistant_open_company-2": "true" })).resolves.toBeUndefined();
    await expect(shownBeside(null, { "assistant_open_company-1": "true" })).resolves.toBeUndefined();
  });
});

describe("AppShell pending members badge", () => {
  it("counts the members waiting for approval", async () => {
    state.accountState = "allowed";
    state.countPendingMembers.mockResolvedValueOnce({ ok: true, data: 3 });
    await renderShell();

    await expect(state.loaders?.pendingMemberCount()).resolves.toBe(3);
  });

  it("shows no badge to members who may not approve members", async () => {
    state.accountState = "allowed";
    state.countPendingMembers.mockRejectedValueOnce(new ForbiddenError("Access denied"));
    await renderShell();

    await expect(state.loaders?.pendingMemberCount()).resolves.toBe(0);
  });

  it("does not hide other failures", async () => {
    state.accountState = "allowed";
    state.countPendingMembers.mockRejectedValueOnce(new Error("database unavailable"));
    await renderShell();

    await expect(state.loaders?.pendingMemberCount()).rejects.toThrow("database unavailable");
  });
});

describe("AppShell setup checklist", () => {
  beforeEach(() => {
    state.accountState = "allowed";
    state.appMode = "cloud";
    state.cookies = [];
    state.user = { companyId: "company-1", role: { isSystemRole: true, permissions: [] } };
    state.captureException.mockReset();
    state.connectedApps.mockReset().mockResolvedValue({ ok: true, data: [] });
    state.connectedAccounts.mockReset().mockResolvedValue({ ok: true, data: [] });
    state.contactsStep.mockReset().mockResolvedValue({ ok: true, data: null });
  });

  it("brings along which steps are done", async () => {
    const contacts = { typeId: "contacts", added: false };
    state.contactsStep.mockResolvedValue({ ok: true, data: contacts });
    state.connectedAccounts.mockResolvedValue({ ok: true, data: [{}] });
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toEqual({
      contacts,
      agentConnected: false,
      inboxConnected: true,
    });
  });

  it("asks for nothing in a workspace whose checklist was hidden", async () => {
    state.cookies = ["get_started_dismissed_company-1"];
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toBeNull();
    expect(state.connectedApps).not.toHaveBeenCalled();
    expect(state.connectedAccounts).not.toHaveBeenCalled();
    expect(state.contactsStep).not.toHaveBeenCalled();
  });

  it("keeps the checklist of a workspace when another one was hidden", async () => {
    state.cookies = ["get_started_dismissed_company-2"];
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toMatchObject({
      agentConnected: false,
      inboxConnected: false,
    });
  });

  it("asks for nothing on the demo, which shows no checklist", async () => {
    state.appMode = "demo";
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toBeNull();
    expect(state.connectedApps).not.toHaveBeenCalled();
  });

  it("has no step for a connection that the member may not see", async () => {
    state.connectedApps.mockRejectedValue(new ForbiddenError("Access denied"));
    state.connectedAccounts.mockResolvedValue({ ok: true, data: [{}] });
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toMatchObject({ agentConnected: null, inboxConnected: true });
    expect(state.captureException).not.toHaveBeenCalled();
  });

  it("has no step, and asks for nothing, where the member may not connect anything", async () => {
    state.user = {
      companyId: "company-1",
      role: {
        isSystemRole: false,
        permissions: [
          { resource: "api", action: "readAll" },
          { resource: "inboxMessages", action: "create" },
        ],
      },
    };
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toMatchObject({
      agentConnected: null,
      inboxConnected: false,
    });
    expect(state.connectedApps).not.toHaveBeenCalled();
  });

  it("keeps the other steps when the contacts cannot be read, and reports that", async () => {
    const failure = new Error("query failed");
    state.contactsStep.mockRejectedValue(failure);
    state.connectedAccounts.mockResolvedValue({ ok: true, data: [{}] });
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toEqual({
      contacts: null,
      agentConnected: false,
      inboxConnected: true,
    });
    expect(state.captureException).toHaveBeenCalledWith(failure, { tags: { kind: "setup-progress" } });
  });

  it("opens the page without the checklist when its state cannot be read, and reports that", async () => {
    const failure = new Error("database unavailable");
    state.connectedAccounts.mockRejectedValue(failure);
    await renderShell();

    await expect(state.loaders?.setupProgress()).resolves.toBeNull();
    expect(state.captureException).toHaveBeenCalledWith(failure, { tags: { kind: "setup-progress" } });
  });
});

describe("AppShell plan card", () => {
  const TRIAL = { status: "trial", hasActiveSubscription: false, checkout: "none", onFreePlan: false };
  const FREE = { ...TRIAL, onFreePlan: true };
  const PAID = { ...TRIAL, status: "active", hasActiveSubscription: true };
  const USAGE = {
    plan: "free",
    limits: FREE_PLAN_USAGE_LIMITS,
    usage: { members: 1, pausedMembers: 0, records: 120, storageBytes: 0, apiRequestsToday: 35 },
  };
  const FIT = { ...EMPTY_PLAN_FIT_USAGE, members: 2, webhooks: 1 };
  const MEMBER = { companyId: "company-1", role: { isSystemRole: false, permissions: [] } };

  async function planCard(subscription: unknown, trialDaysLeft: number | null) {
    await renderShell();
    return state.loaders?.planCard(subscription, trialDaysLeft);
  }

  beforeEach(() => {
    state.accountState = "allowed";
    state.appMode = "cloud";
    state.cookies = [];
    state.user = { companyId: "company-1", role: { isSystemRole: true, permissions: [] } };
    state.captureException.mockReset();
    state.planUsage.mockReset().mockResolvedValue({ ok: true, data: USAGE });
    state.planFit.mockReset().mockResolvedValue({ ok: true, data: FIT });
  });

  it("brings along what a workspace on Free has used", async () => {
    await expect(planCard(FREE, 0)).resolves.toEqual({ kind: "free", usage: USAGE });
    expect(state.planFit).not.toHaveBeenCalled();
  });

  it("brings along what would stop in the last days of a trial", async () => {
    await expect(planCard(TRIAL, 3)).resolves.toEqual({ kind: "trial", daysLeft: 3, fit: FIT });
    expect(state.planUsage).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, number, Partial<typeof state>]>([
    ["a paid plan", PAID, 0, {}],
    ["a trial with more than four days left", TRIAL, 5, {}],
    ["the demo", FREE, 0, { appMode: "demo" }],
    ["a workspace on a server of its own", FREE, 0, { appMode: "self-hosted" }],
    ["a member who may not open Billing", FREE, 0, { user: MEMBER }],
    ["a closed Free card", FREE, 0, { cookies: ["free_card_dismissed_company-1"] }],
    ["a closed trial card", TRIAL, 3, { cookies: ["trial_card_dismissed_company-1"] }],
  ])("asks for nothing for %s", async (_, subscription, trialDaysLeft, situation) => {
    Object.assign(state, situation);

    await expect(planCard(subscription, trialDaysLeft)).resolves.toBeNull();
    expect(state.planUsage).not.toHaveBeenCalled();
    expect(state.planFit).not.toHaveBeenCalled();
  });

  it("keeps the card of a workspace when the one of another workspace was closed", async () => {
    state.cookies = ["free_card_dismissed_company-2"];

    await expect(planCard(FREE, 0)).resolves.toEqual({ kind: "free", usage: USAGE });
  });

  it("comes back on the last day of the trial until it is closed again", async () => {
    state.cookies = ["trial_card_dismissed_company-1"];
    await expect(planCard(TRIAL, 1)).resolves.toEqual({ kind: "trial", daysLeft: 1, fit: FIT });

    state.cookies = ["trial_card_dismissed_company-1", "trial_card_dismissed_company-1_last_day"];
    await expect(planCard(TRIAL, 1)).resolves.toBeNull();
  });

  it("stays closed on the last day of the trial when nothing would stop", async () => {
    state.cookies = ["trial_card_dismissed_company-1"];
    state.planFit.mockResolvedValue({ ok: true, data: EMPTY_PLAN_FIT_USAGE });

    await expect(planCard(TRIAL, 1)).resolves.toBeNull();
  });

  it("opens the page with a card without figures when these cannot be read, and reports that", async () => {
    const failure = new Error("database unavailable");
    state.planUsage.mockRejectedValue(failure);
    state.planFit.mockRejectedValue(failure);

    await expect(planCard(FREE, 0)).resolves.toEqual({ kind: "free", usage: null });
    await expect(planCard(TRIAL, 3)).resolves.toEqual({ kind: "trial", daysLeft: 3, fit: null });
    expect(state.captureException.mock.calls).toEqual([
      [failure, { tags: { kind: "plan-card" } }],
      [failure, { tags: { kind: "plan-card" } }],
    ]);
  });
});
