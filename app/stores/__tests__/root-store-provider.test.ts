import type { ReactNode } from "react";
import type { Root as ReactRoot } from "react-dom/client";
import type { RootStoreInitialState } from "../root-store.provider";
import type { TenantUser } from "@/features/user/user.schema";

import { act, createElement, Suspense, use } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Action, Locale, Resource, Status, SubscriptionPlan, SubscriptionStatus, Theme } from "@/generated/prisma";

vi.mock("../root.store", () => ({
  RootStore: class {
    readonly appMode: string;
    readonly localeStore = {
      locale: "en",
      setLocale: (locale: string) => {
        this.localeStore.locale = locale;
      },
    };
    readonly userStore = {
      user: null as TenantUser | null,
      setUser: (user: TenantUser | null) => {
        this.userStore.user = user;
      },
      can: () => this.userStore.user !== null,
    };
    readonly recordWorkspaceStore = {
      navigation: null as RootStoreInitialState["recordNavigation"],
      setNavigation: (navigation: RootStoreInitialState["recordNavigation"]) => {
        this.recordWorkspaceStore.navigation = navigation;
      },
    };
    readonly sidebarLayoutStore = {
      layout: null as RootStoreInitialState["sidebarLayout"],
      setLayout: (layout: RootStoreInitialState["sidebarLayout"]) => {
        this.sidebarLayoutStore.layout = layout;
      },
    };
    readonly workspacesStore = {
      items: [] as NonNullable<RootStoreInitialState["workspaces"]>,
      setWorkspaces: (items: NonNullable<RootStoreInitialState["workspaces"]>) => {
        this.workspacesStore.items = items;
      },
    };
    readonly subscriptionStore = {
      subscription: null as RootStoreInitialState["subscription"],
      setSubscription: (subscription: RootStoreInitialState["subscription"]) => {
        this.subscriptionStore.subscription = subscription;
      },
    };
    readonly intlStore = {
      markClientHydrated: () => undefined,
      formatNumber: (value: number) =>
        new Intl.NumberFormat(this.localeStore.locale === "de" ? "de-DE" : "en-US").format(value),
    };

    constructor(appMode: string) {
      this.appMode = appMode;
    }
  },
}));

import { RootStoreProvider } from "../root-store.provider";
import { useRootStore } from "@/core/stores/root-store.provider";

const mountedRoots: ReactRoot[] = [];
const mountedContainers: HTMLElement[] = [];

let delayHydration = false;
let releaseHydration: (() => void) | null = null;
let hydrationDelay: Promise<void> | null = null;

const initialState: RootStoreInitialState = {
  locale: "de",
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    companyId: "company-1",
    email: "test@example.com",
    firstName: "Test",
    lastName: "User",
    roleId: null,
    status: Status.active,
    country: "de",
    avatarUrl: null,
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    updatedAt: new Date("2025-01-01T00:00:00.000Z"),
    displayLanguage: Locale.de,
    formattingLocale: Locale.system,
    theme: Theme.system,
    agreeToTerms: true,
    lastActiveAt: null,
    onboardingWizardCompletedAt: new Date("2025-01-01T00:00:00.000Z"),
    role: { isSystemRole: true, permissions: [] },
  } as unknown as TenantUser,
  subscription: {
    status: SubscriptionStatus.active,
    plan: SubscriptionPlan.pro,
    quantity: 1,
    activeUsers: 1,
    trialEndDate: null,
    currentPeriodEnd: null,
    hasBillingPortal: false,
    hasActiveSubscription: true,
    checkout: "none",
    onFreePlan: false,
    pausedMembers: 0,
  },
  sidebarLayout: { sections: [] } as unknown as NonNullable<RootStoreInitialState["sidebarLayout"]>,
  workspaces: [
    {
      companyId: "company-1",
      name: "Acme",
      slug: "acme",
      logoUrl: null,
      status: Status.active,
      inactiveReason: null,
      roleName: "Admin",
      isAdmin: true,
      isCurrent: true,
      activeMemberCount: 1,
      subscription: null,
      joinedAt: new Date("2025-01-01T00:00:00.000Z"),
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
    },
  ],
};

function DelayedBoundary({ children }: { children: ReactNode }) {
  if (delayHydration && hydrationDelay) use(hydrationDelay);
  return children;
}

function InitialStateProbe() {
  const rootStore = useRootStore();
  const values = [
    rootStore.userStore.can(Resource.routines, Action.readAll) ? "allowed" : "blocked",
    rootStore.subscriptionStore.subscription?.plan,
    rootStore.intlStore.formatNumber(1234.5),
    rootStore.sidebarLayoutStore.layout ? "sidebar" : "default-sidebar",
    rootStore.workspacesStore.items[0]?.name ?? "no-workspace",
  ];
  return createElement("span", { "data-initial-state": true }, values.join("|"));
}

function TestApp() {
  const children = createElement(
    Suspense,
    { fallback: createElement("span", { "data-fallback": true }) },
    createElement(DelayedBoundary, null, createElement(InitialStateProbe)),
  );
  const props = { appMode: "cloud", initialState } as Parameters<typeof RootStoreProvider>[0];
  return createElement(RootStoreProvider, props, children);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  delayHydration = false;
  releaseHydration = null;
  hydrationDelay = null;
});

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

describe("RootStoreProvider initial state", () => {
  it("seeds permission, subscription, locale, the sidebar layout and the workspaces before a delayed child hydrates", async () => {
    const html = renderToString(createElement(TestApp));
    expect(html).toContain("allowed|pro|1.234,5|sidebar|Acme");

    hydrationDelay = new Promise<void>((resolve) => {
      releaseHydration = resolve;
    });
    delayHydration = true;

    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.append(container);
    mountedContainers.push(container);

    const recoverableErrors: unknown[] = [];
    let root: ReactRoot | undefined;
    await act(async () => {
      root = hydrateRoot(container, createElement(TestApp), {
        onRecoverableError: (error) => recoverableErrors.push(error),
      });
      await Promise.resolve();
    });
    if (!root) throw new Error("Expected hydration to create a React root");
    mountedRoots.push(root);

    expect(window.history.state).toMatchObject({
      __customermatesHistory: { session: expect.any(String), index: expect.any(Number) },
    });

    expect(container.querySelector("[data-initial-state]")?.textContent).toBe("allowed|pro|1.234,5|sidebar|Acme");

    await act(async () => {
      delayHydration = false;
      releaseHydration?.();
      await hydrationDelay;
    });

    await vi.waitFor(() => {
      expect(container.querySelector("[data-initial-state]")?.textContent).toBe("allowed|pro|1.234,5|sidebar|Acme");
    });
    expect(recoverableErrors).toEqual([]);
  });
});
