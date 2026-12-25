import { act, Suspense, use, useState, type ReactNode } from "react";
import { observable, runInAction } from "mobx";
import { jsx } from "react/jsx-runtime";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BaseFormStore } from "@/core/base/base-form.store";

import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";

const state = vi.hoisted(() => ({
  appMode: "cloud" as "cloud" | "demo",
  navigationGuard: null as NavigationGuardController | null,
  pathname: "/dashboard",
  searchParams: {} as Record<string, string[]>,
  refresh: vi.fn(),
  currentUser: null as { id: string } | null,
  navigationRenderActive: false,
  renderPhaseUserWrites: [] as Array<{ id: string } | null>,
  closeAllModals: vi.fn(),
  setSubscription: vi.fn(),
  setUser: vi.fn(),
  setRecordNavigation: vi.fn(),
  setWorkspaces: vi.fn(),
}));

state.setUser.mockImplementation((user: { id: string } | null) => {
  if (state.navigationRenderActive) state.renderPhaseUserWrites.push(user);
  state.currentUser = user;
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => state.searchParams[key]?.[0] ?? null,
    getAll: (key: string) => state.searchParams[key] ?? [],
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  FallbackWorkspaceSlugProvider: ({ children }: { children: ReactNode }) => children,
  usePathname: () => state.pathname,
  useRouter: () => ({ refresh: state.refresh }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    appMode: state.appMode,
    navigationGuard: state.navigationGuard,
    closeAllModals: state.closeAllModals,
    subscriptionStore: { setSubscription: state.setSubscription },
    recordWorkspaceStore: { setNavigation: state.setRecordNavigation },
    sidebarLayoutStore: { setLayout: () => undefined },
    keyboardShortcutsStore: { setPreferences: () => undefined },
    workspacesStore: { setWorkspaces: state.setWorkspaces },
    userStore: {
      get user() {
        return state.currentUser;
      },
      setUser: state.setUser,
    },
  }),
}));

vi.mock("@/app/components/app-sidebar", () => ({
  AppSidebar: ({ operatorConsoleVisible }: { operatorConsoleVisible?: boolean }) =>
    jsx("aside", {
      "data-app-sidebar": true,
      "data-operator-console-visible": operatorConsoleVisible,
    }),
}));
vi.mock("@/app/components/app-topbar", () => ({
  AppTopBar: ({ operatorConsoleVisible }: { operatorConsoleVisible: boolean }) =>
    jsx("div", {
      "data-app-topbar": true,
      "data-operator-console-visible": operatorConsoleVisible,
    }),
}));
vi.mock("@/app/components/public-navigation/public-navbar", () => ({
  PublicNavbar: ({ onboardingIntent }: { onboardingIntent?: string }) =>
    jsx("div", {
      "data-onboarding-intent": onboardingIntent,
      "data-public-navbar": true,
    }),
}));
vi.mock("@/app/components/shell-header", () => ({ ShellHeader: () => null }));
vi.mock("@/app/components/topbar-actions-context", () => ({
  TopBarActionsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/layout/skip-link", () => ({
  MAIN_CONTENT_ID: "main-content",
  SkipLink: () => jsx("a", { href: "#main-content" }),
}));
vi.mock("@/components/ui/sidebar", () => ({
  SidebarInset: ({ children, id }: { children: ReactNode; id?: string }) => jsx("main", { id, children }),
  SidebarProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/shared/app-locale-preference-sync", () => ({
  AppLocalePreferenceSync: () => jsx("span", { "data-locale-preference-sync": true }),
}));
vi.mock("../protected-enhancements-context", () => ({
  ProtectedEnhancementsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/app/components/workspaces/workspace-unavailable-dialog", () => ({
  WorkspaceUnavailableDialog: () => jsx("span", { "data-workspace-unavailable-dialog": true }),
}));

import { NavigationSwitch } from "../navigation-switch";

type NavigationSwitchProps = Parameters<typeof NavigationSwitch>[0];

const appUser = {
  id: "00000000-0000-4000-8000-000000000001",
  companyId: "company-1",
  email: "test@example.com",
  firstName: "Test",
  lastName: "User",
  roleId: null,
  status: "active",
  avatarUrl: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  displayLanguage: "en",
  formattingLocale: "system",
  theme: "system",
  agreeToTerms: true,
  lastActiveAt: null,
  onboardingWikiStepCompletedAt: new Date("2026-01-01T00:00:00.000Z"),
  onboardingWizardCompletedAt: new Date("2026-01-01T00:00:00.000Z"),
  role: null,
} satisfies NonNullable<NavigationSwitchProps["appUser"]>;

const replacementAppUser = {
  ...appUser,
  id: "00000000-0000-4000-8000-000000000002",
  companyId: "company-2",
  email: "replacement@example.com",
} satisfies NonNullable<NavigationSwitchProps["appUser"]>;

function NavigationRenderMarker({ active }: { active: boolean }) {
  state.navigationRenderActive = active;
  return null;
}

function renderWithinNavigationMarkers(props: NavigationSwitchProps) {
  root.render([
    jsx(NavigationRenderMarker, { key: "before", active: true }),
    jsx(NavigationSwitch, { key: "switch", ...props }),
    jsx(NavigationRenderMarker, { key: "after", active: false }),
  ]);
}

function allowedProps(): Omit<NavigationSwitchProps, "children"> {
  return {
    accountState: "allowed",
    appUser: null,
    channelsNeedingActionCount: 0,
    emailVerified: true,
    legalStatus: null,
    operatorConsoleVisible: false,
    sidebarUser: {
      avatarUrl: null,
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
      role: { isSystemRole: true, permissions: [] },
    },
    subscription: null,
    pendingMemberCount: 0,
    trialDaysLeft: null,
    unreadThreadCount: 0,
    userDisplayLanguage: "en",
  };
}

let container: HTMLDivElement;
let root: Root;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const scrollTo = vi.fn(function (this: Element, { top = this.scrollTop }: ScrollToOptions) {
  this.scrollTop = top;
});

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
  state.pathname = "/dashboard";
  state.currentUser = null;
  state.navigationRenderActive = false;
  state.renderPhaseUserWrites = [];
  state.appMode = "cloud";
  state.navigationGuard = new NavigationGuardController();
  state.pathname = "/dashboard";
  state.searchParams = {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("NavigationSwitch account-state refresh", () => {
  it("synchronizes a signed-out account after render without mutating the store during render", () => {
    const allowed = { ...allowedProps(), appUser };
    state.currentUser = appUser;

    act(() => {
      renderWithinNavigationMarkers({ ...allowed, children: "page" });
    });
    state.renderPhaseUserWrites = [];

    act(() => {
      renderWithinNavigationMarkers({
        ...allowed,
        accountState: "unauthenticated",
        appUser: null,
        sidebarUser: null,
        children: "signed out",
      });
    });

    expect(state.renderPhaseUserWrites).toEqual([]);
    expect(state.setUser).toHaveBeenLastCalledWith(null);
    expect(state.currentUser).toBeNull();
  });

  it("synchronizes an account replacement after render without mutating the store during render", () => {
    const allowed = { ...allowedProps(), appUser };
    state.currentUser = appUser;

    act(() => {
      renderWithinNavigationMarkers({ ...allowed, children: "first account" });
    });
    state.renderPhaseUserWrites = [];

    act(() => {
      renderWithinNavigationMarkers({
        ...allowed,
        appUser: replacementAppUser,
        children: "replacement account",
      });
    });

    expect(state.renderPhaseUserWrites).toEqual([]);
    expect(state.setUser).toHaveBeenLastCalledWith(replacementAppUser);
    expect(state.currentUser).toBe(replacementAppUser);
  });

  it("keeps the workspace list in sync and guards every shell against a switch in another tab", () => {
    const workspaces = [
      {
        companyId: "company-1",
        name: "Acme",
        slug: "acme",
        logoUrl: null,
        status: "active",
        inactiveReason: null,
        roleName: "Admin",
        isAdmin: true,
        isCurrent: true,
        activeMemberCount: 2,
        subscription: null,
        joinedAt: new Date("2026-01-01T00:00:00.000Z"),
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ] satisfies NonNullable<NavigationSwitchProps["workspaces"]>;

    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), workspaces, children: "page" }));
    });

    expect(state.setWorkspaces).toHaveBeenLastCalledWith(workspaces);
    expect(container.querySelector("[data-workspace-unavailable-dialog]")).not.toBeNull();

    act(() => {
      root.render(
        jsx(NavigationSwitch, {
          ...allowedProps(),
          accountState: "unauthenticated",
          sidebarUser: null,
          children: "signed out",
        }),
      );
    });

    expect(state.setWorkspaces).toHaveBeenLastCalledWith([]);
    expect(container.querySelector("[data-workspace-unavailable-dialog]")).not.toBeNull();
  });

  it("uses the normal app shell for an allowed operator route", () => {
    state.pathname = "/operator/users";

    act(() => {
      root.render(
        jsx(NavigationSwitch, {
          ...allowedProps(),
          operatorConsoleVisible: true,
          children: jsx("div", { "data-operator-content": true }),
        }),
      );
    });

    expect(container.querySelector("[data-operator-content]")).not.toBeNull();
    expect(container.querySelector("[data-app-sidebar]")?.getAttribute("data-operator-console-visible")).toBe("true");
    expect(container.querySelector("[data-app-topbar]")?.getAttribute("data-operator-console-visible")).toBe("true");
  });

  it("begins the app with a way past the sidebar", () => {
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" }));
    });

    const [first, second] = container.querySelectorAll("a, aside");
    expect(first.getAttribute("href")).toBe("#main-content");
    expect(second.hasAttribute("data-app-sidebar")).toBe(true);
    expect(container.querySelector("main#main-content")?.textContent).toContain("page");
  });

  it.each([
    ["cloud", true],
    ["demo", false],
  ] as const)("renders stored locale reconciliation in %s mode: %s", (appMode, expected) => {
    state.appMode = appMode;

    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" }));
    });

    expect(container.querySelector("[data-locale-preference-sync]") !== null).toBe(expected);
  });

  it("leaves the account state of a server-rendered path to its page, which may be redirecting away", () => {
    state.pathname = "/auth/pending";

    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "pending" }));
    });
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "pending again" }));
    });

    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("refreshes the account state once a client navigation reaches a path with another blocker", () => {
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "dashboard" }));
    });
    expect(state.refresh).not.toHaveBeenCalled();

    state.pathname = "/auth/pending";
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "pending" }));
    });
    expect(state.refresh).toHaveBeenCalledOnce();

    state.pathname = "/dashboard";
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "dashboard" }));
    });
    state.pathname = "/auth/pending";
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "pending" }));
    });
    expect(state.refresh).toHaveBeenCalledTimes(2);
  });

  it("refreshes when a background tab becomes visible and removes its listener on unmount", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const props = allowedProps();

    act(() => {
      root.render(jsx(NavigationSwitch, { ...props, children: "page" }));
    });

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());

    act(() => root.render(jsx("div", {})));
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(state.refresh).toHaveBeenCalledOnce();
  });

  it("coalesces visibility events until the route transition completes, then permits a fresh read", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    let release: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let blocked = true;
    let update: () => void = () => undefined;
    function Route() {
      const [version, setVersion] = useState(0);
      update = () => setVersion((current) => current + 1);
      if (version > 0 && blocked) use(pending);
      return `route ${version}`;
    }
    state.refresh.mockImplementation(() => update());
    try {
      act(() =>
        root.render(
          jsx(Suspense, {
            fallback: "loading",
            children: jsx(NavigationSwitch, { ...allowedProps(), children: jsx(Route, {}) }),
          }),
        ),
      );
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        document.dispatchEvent(new Event("visibilitychange"));
        await settle();
      });
      expect(state.refresh).toHaveBeenCalledOnce();
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await settle();
      });
      expect(state.refresh).toHaveBeenCalledOnce();
      expect(container.textContent).toContain("route 0");
      await act(async () => {
        blocked = false;
        release();
        await pending;
      });
      expect(container.textContent).toContain("route 1");
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await settle();
      });
      expect(state.refresh).toHaveBeenCalledTimes(2);
      expect(container.textContent).toContain("route 2");
    } finally {
      state.refresh.mockReset();
    }
  });

  it.each(["dirty", "saving"] as const)(
    "defers and coalesces visibility refreshes while a registered form is %s",
    async (blockedBy) => {
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      const guard = state.navigationGuard;
      if (!guard) throw new Error("Navigation guard was not initialized");
      const form = observable({
        hasUnsavedChanges: blockedBy === "dirty",
        isLoading: blockedBy === "saving",
        withUnsavedChangesGuard: true,
        title: "Unsaved title",
        markdown: "Unsaved body",
      });
      guard.register(form as unknown as BaseFormStore);
      act(() => root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" })));

      for (let index = 0; index < 3; index += 1) {
        visibility.mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        visibility.mockReturnValue("visible");
        document.dispatchEvent(new Event("visibilitychange"));
      }

      expect(guard.isRouteRefreshBlocked).toBe(true);
      await settle();
      expect(state.refresh).not.toHaveBeenCalled();
      expect(form.title).toBe("Unsaved title");
      expect(form.markdown).toBe("Unsaved body");
      act(() => {
        runInAction(() => {
          form.hasUnsavedChanges = false;
          form.isLoading = false;
        });
      });
      await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
      expect(guard.isRouteRefreshBlocked).toBe(false);
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(2));
      guard.unregister(form as unknown as BaseFormStore);
    },
  );

  it("discards a deferred visibility refresh after the navigation shell unmounts", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const guard = state.navigationGuard;
    if (!guard) throw new Error("Navigation guard was not initialized");
    const form = observable({
      hasUnsavedChanges: true,
      isLoading: false,
      withUnsavedChangesGuard: true,
    });
    guard.register(form as unknown as BaseFormStore);
    act(() => root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" })));
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();

    act(() => root.render(jsx("div", {})));
    act(() => guard.unregister(form as unknown as BaseFormStore));
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("waits for a visible tab if a deferred refresh becomes safe while the tab is hidden", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const guard = state.navigationGuard;
    if (!guard) throw new Error("Navigation guard was not initialized");
    const form = observable({
      hasUnsavedChanges: true,
      isLoading: false,
      withUnsavedChangesGuard: true,
    });
    guard.register(form as unknown as BaseFormStore);
    act(() => root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" })));
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    act(() => {
      runInAction(() => {
        form.hasUnsavedChanges = false;
      });
    });
    await settle();
    expect(state.refresh).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
    guard.unregister(form as unknown as BaseFormStore);
  });

  it("keeps the top bar and page content in the same vertical scrollport", () => {
    act(() => {
      root.render(
        jsx(NavigationSwitch, {
          ...allowedProps(),
          children: jsx("div", { "data-page-content": true }),
        }),
      );
    });

    const topbar = container.querySelector<HTMLElement>("[data-app-topbar]");
    const page = container.querySelector<HTMLElement>("[data-page-content]");
    const scrollport = topbar?.parentElement;

    expect(scrollport).toBe(page?.parentElement?.parentElement);
    expect(scrollport?.className).toContain("overflow-y-auto");
    expect(scrollport?.className).toContain("[--table-sticky-top:4rem]");
  });

  it("keeps the public header and page in one route-resetting scrollport", () => {
    state.pathname = "/auth/signin";

    act(() => {
      root.render(
        jsx(NavigationSwitch, {
          ...allowedProps(),
          children: jsx("div", { "data-page-content": true }),
        }),
      );
    });

    const navbar = container.querySelector<HTMLElement>("[data-public-navbar]");
    const header = navbar?.parentElement;
    const page = container.querySelector<HTMLElement>("[data-page-content]");
    const pageFrame = page?.parentElement;
    const scrollport = container.querySelector<HTMLElement>("[data-public-scrollport]");
    const main = scrollport?.querySelector("main");

    expect(header?.tagName).toBe("HEADER");
    expect(header?.parentElement).toBe(scrollport);
    expect(header?.className).toContain("sticky");
    expect(header?.classList.contains("shrink-0")).toBe(true);
    expect(page?.closest("[data-public-scrollport]")).toBe(scrollport);
    expect(main?.parentElement).toBe(scrollport);
    expect(pageFrame?.parentElement).toBe(main);
    expect(main?.classList.contains("flex")).toBe(true);
    expect(main?.classList.contains("flex-1")).toBe(true);
    expect(main?.classList.contains("flex-col")).toBe(true);
    expect(pageFrame?.classList.contains("flex")).toBe(true);
    expect(pageFrame?.classList.contains("flex-1")).toBe(true);
    expect(scrollport?.classList.contains("flex")).toBe(true);
    expect(scrollport?.classList.contains("flex-col")).toBe(true);
    expect(scrollport?.className).toContain("h-svh");
    expect(scrollport?.className).toContain("overflow-y-auto");
    expect(scrollport?.className).toContain("[--table-sticky-top:4rem]");
    expect(scrollport?.className).toContain("[--toc-sticky-top:4rem]");
    expect(scrollport?.className).toContain("[--toc-anchor-offset:5rem]");
    expect(main?.classList.contains("[&_:focus-visible]:scroll-mt-19")).toBe(true);
    expect(main?.classList.contains("xl:[&_:focus-visible]:scroll-mt-17")).toBe(true);

    if (scrollport) scrollport.scrollTop = 480;
    state.pathname = "/auth/signup";
    act(() => {
      root.render(
        jsx(NavigationSwitch, {
          ...allowedProps(),
          children: jsx("div", { "data-page-content": true }),
        }),
      );
    });
    expect(scrollport?.scrollTop).toBe(0);
  });

  it("opens every page at the top or at the linked section and keeps where the browser jumped on a full load", () => {
    const browserPosition = vi.spyOn(Element.prototype, "scrollTop", "get").mockReturnValue(480);
    const scrollIntoView = vi.fn();
    const section = document.createElement("section");
    section.id = "für-wen";
    section.scrollIntoView = scrollIntoView;
    document.body.append(section);
    const render = (pathname: string) => {
      state.pathname = pathname;
      act(() => {
        root.render(
          jsx(NavigationSwitch, {
            ...allowedProps(),
            children: jsx("div", { "data-page-content": true }),
          }),
        );
      });
    };

    try {
      window.history.replaceState(null, "", "#f%C3%BCr-wen");
      render("/auth/signin");
      expect(scrollTo).not.toHaveBeenCalled();
      expect(scrollIntoView).not.toHaveBeenCalled();

      browserPosition.mockReturnValue(0);
      render("/auth/signup");
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ behavior: "instant", top: 0 });
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: "instant" });
      expect(scrollIntoView).toHaveBeenCalledAfter(scrollTo);

      act(() => root.unmount());
      root = createRoot(container);
      render("/auth/signin");
      expect(scrollTo).toHaveBeenCalledOnce();
      expect(scrollIntoView).toHaveBeenCalledTimes(2);

      for (const [index, hash] of ["#missing", "#%", ""].entries()) {
        window.history.replaceState(null, "", hash || window.location.pathname);
        render(index % 2 === 0 ? "/auth/signup" : "/auth/signin");
        expect(scrollTo, hash).toHaveBeenCalledTimes(index + 2);
      }
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      window.history.replaceState(null, "", window.location.pathname);
      section.remove();
    }
  });

  it("opens a page the reader comes back to where they left it, also after another shell was shown", () => {
    const historyEntry = { key: "article" };
    vi.stubGlobal("navigation", { currentEntry: historyEntry });
    const open = (key: string, pathname: string) => {
      historyEntry.key = key;
      state.pathname = pathname;
      act(() => {
        root.render(jsx(NavigationSwitch, { ...allowedProps(), children: jsx("div", { "data-page-content": true }) }));
      });
    };
    const position = () => container.querySelector("[data-public-scrollport]")?.scrollTop;
    const readTo = (top: number) =>
      act(() => {
        const scrollport = container.querySelector("[data-public-scrollport]");
        if (scrollport) scrollport.scrollTop = top;
        scrollport?.dispatchEvent(new Event("scroll"));
      });

    try {
      open("article", "/auth/signin");
      readTo(5000);
      open("trial", "/auth/signup");
      expect(position()).toBe(0);
      readTo(300);

      open("article", "/auth/signin");
      expect(position()).toBe(5000);
      open("trial", "/auth/signup");
      expect(position()).toBe(300);

      act(() => root.unmount());
      root = createRoot(container);
      open("article", "/auth/signin");
      expect(position()).toBe(5000);
      open("article", "/auth/signup");
      expect(position(), "another page in the same history entry").toBe(0);
      open("article opened again by a link", "/auth/signin");
      expect(position()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("drops the session hint of a full page load, so the public navbar shows the known session's Sign out", () => {
    state.pathname = "/onboarding";
    document.documentElement.setAttribute("data-session-hint", "");

    act(() => {
      root.render(
        jsx(NavigationSwitch, { ...allowedProps(), accountState: "onboarding", sidebarUser: null, children: "page" }),
      );
    });

    expect(container.querySelector("[data-public-navbar]")).not.toBeNull();
    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(false);
  });

  it("passes one unambiguous onboarding intent to the public navbar", () => {
    state.pathname = "/auth/signin";
    state.searchParams = { intent: ["signed.intent"] };

    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" }));
    });
    expect(container.querySelector("[data-public-navbar]")?.getAttribute("data-onboarding-intent")).toBe(
      "signed.intent",
    );

    state.searchParams = { intent: ["signed.intent", "second.intent"] };
    act(() => {
      root.render(jsx(NavigationSwitch, { ...allowedProps(), children: "page" }));
    });
    expect(container.querySelector("[data-public-navbar]")?.hasAttribute("data-onboarding-intent")).toBe(false);
  });
});
