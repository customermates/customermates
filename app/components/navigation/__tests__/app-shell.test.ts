import type { ReactElement } from "react";
import type { PermissionRole } from "@/core/base/permission.service";

import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  accountState: "unauthenticated" as "unauthenticated" | "unregistered" | "allowed",
  appMode: "cloud" as "cloud" | "demo",
  cookies: [] as string[],
  user: null as null | { companyId: string; role: PermissionRole },
  messages: { SignInForm: { signInTitle: "Sign in" }, Common: { actions: { save: "Save" } } },
  loaders: null as null | { pendingMemberCount: () => Promise<number>; setupProgress: () => Promise<unknown> },
  countPendingMembers: vi.fn(),
  connectedApps: vi.fn(),
  connectedAccounts: vi.fn(),
  contactsStep: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined, has: (name: string) => state.cookies.includes(name) }),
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
vi.mock("../sidebar-user", () => ({ toSidebarUser: () => null }));

import { AppShell } from "../app-shell";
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
