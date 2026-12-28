import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RuntimeIdentity } from "@/components/layout/layout.store";

import { act, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LayoutStore } from "@/components/layout/layout.store";
import { SETTINGS_SECTIONS } from "@/core/navigation/settings-sections";

import { OPERATOR_SUBROUTES } from "../navigation/operator-sections";

const route = vi.hoisted(() => ({
  pathname: "/en/w/acme/dashboard",
  search: "",
  layoutStore: null as LayoutStore | null,
  registerRoute: vi.fn(() => () => undefined),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(route.search),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    recordWorkspaceStore: { registerRoute: route.registerRoute, routeReady: () => true },
    layoutStore: route.layoutStore,
  }),
}));
vi.mock("@/core/errors/client-reporter", () => ({ captureError: vi.fn() }));
vi.mock("@/core/errors/report-application-error", () => ({ notifyWorkspaceChanged: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, ...props }: { children?: ReactNode; href: string }) => (
    <a {...props} href={href}>
      {children}
    </a>
  ),
  usePathname: () => route.pathname.replace("/en/w/acme", ""),
}));
vi.mock("../topbar-actions-context", () => ({ useTopBarActions: () => ({ actions: null, override: null }) }));
vi.mock("../shell-header", () => ({
  ShellHeader: ({ children }: { children?: ReactNode }) => <header>{children}</header>,
}));

import WorkspaceErrorPage from "@/app/[locale]/(protected)/w/[workspace]/error";
import { RecordUnavailableBreadcrumb } from "@/components/records/record-unavailable-breadcrumb";

import { AppTopBar } from "../app-topbar";

const RECORD_ID = "bcad5c22-5549-4847-93e4-c17296828b76";

const PAGES: [path: string, label: string][] = [
  ["/dashboard", "NavigationBar.dashboard"],
  ["/calendar", "Planner.title"],
  ["/inbox", "NavigationBar.inbox"],
  ["/notifications", "NavigationBar.notifications"],
  ["/wiki", "NavigationBar.wiki"],
  ["/automations", "NavigationBar.automations"],
  ["/trash", "NavigationBar.trash"],
  ["/configure", "RecordModel.configure"],
  ...Object.values(SETTINGS_SECTIONS)
    .flat()
    .map(({ slug, labelKey }): [string, string] => [`/settings/${slug}`, labelKey]),
];

let container: HTMLDivElement;
let root: Root;

function show(
  path: string,
  { identity, page, search = "" }: { identity?: RuntimeIdentity; page?: ReactNode; search?: string } = {},
) {
  route.pathname = path.startsWith("/operator") ? `/en${path}` : `/en/w/acme${path}`;
  route.search = search;
  route.layoutStore = new LayoutStore();
  if (identity) route.layoutStore.setRuntimeIdentity(identity);
  act(() =>
    root.render(
      <Fragment key={crypto.randomUUID()}>
        <AppTopBar operatorConsoleVisible />

        {page}
      </Fragment>,
    ),
  );
}

function spokenText(element: Element) {
  const spoken = element.cloneNode(true) as Element;
  for (const hidden of spoken.querySelectorAll("[aria-hidden='true']")) hidden.remove();
  return spoken.textContent;
}

function pageHeadings() {
  return [...container.querySelectorAll("h1")].map(spokenText);
}

function pathInTopBar() {
  return [...container.querySelectorAll("header li:not([role='presentation'])")].map(spokenText);
}

function recordIdentity(record: Partial<NonNullable<RuntimeIdentity["record"]>> = {}): RuntimeIdentity {
  return {
    scope: "entity",
    key: "records:deal",
    title: "Deals",
    pictureUrl: null,
    avatarKind: null,
    record: { id: RECORD_ID, title: "Website relaunch", pictureUrl: null, showAvatar: true, ...record },
  };
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("page heading in the top bar", () => {
  it.each(PAGES)("names %s with the last part of the breadcrumb", (path, label) => {
    show(path);

    expect(pageHeadings()).toEqual([label]);
  });

  it.each(OPERATOR_SUBROUTES.map(({ slug, labelKey }) => [slug, labelKey]))(
    "names the operator page %s",
    (slug, label) => {
      show(`/operator/${slug}`);

      expect(pageHeadings()).toEqual([label]);
    },
  );

  it("names a list, a record, a list in the data model and a conversation once they are known", () => {
    const list = { ...recordIdentity(), record: undefined };

    show("/records/deal");
    expect(pageHeadings()).toEqual([]);

    show("/records/deal", { identity: list });
    expect(pageHeadings()).toEqual(["Deals"]);

    show(`/records/deal/${RECORD_ID}`, { identity: list });
    expect(pageHeadings()).toEqual([]);

    show(`/records/deal/${RECORD_ID}`, { identity: recordIdentity() });
    expect(pageHeadings()).toEqual(["Website relaunch"]);

    show("/configure", { identity: { ...list, key: "configure" } });
    expect(pageHeadings()).toEqual(["Deals"]);

    show("/inbox", {
      identity: { ...list, scope: "inbox", key: "thread", title: "Anna Schmidt", avatarKind: "messaging" },
      search: "threadId=thread",
    });
    expect(pageHeadings()).toEqual(["Anna Schmidt"]);
  });

  it("leaves the heading to a page that failed, and keeps the path that led there", () => {
    const page = <WorkspaceErrorPage error={new Error("failed")} reset={vi.fn()} />;

    show("/settings/members", { page });
    expect(pageHeadings()).toEqual(["ErrorCard.title"]);
    expect(pathInTopBar()).toEqual(["NavigationBar.settings", "SettingsNav.members"]);

    show(`/records/deal/${RECORD_ID}`, { identity: recordIdentity(), page });
    expect(pageHeadings()).toEqual(["ErrorCard.title"]);
    expect(pathInTopBar()).toEqual(["Deals", "Website relaunch"]);
  });

  it("says in the path that a list or a record is missing or closed, and leaves the heading to the page", () => {
    show("/records/deal", { page: <RecordUnavailableBreadcrumb kind="missing" /> });
    expect(pathInTopBar()).toEqual(["NotFoundPage.title"]);
    expect(pageHeadings()).toEqual([]);

    show(`/records/deal/${RECORD_ID}`, { page: <RecordUnavailableBreadcrumb kind="denied" /> });
    expect(pathInTopBar()).toEqual(["RecordModel.records", "AccessDeniedPage.title"]);
    expect(pageHeadings()).toEqual([]);

    show("/settings/general", { page: <RecordUnavailableBreadcrumb kind="missing" /> });
    expect(pathInTopBar()).toEqual(["NavigationBar.settings", "SettingsNav.general"]);
    expect(pageHeadings()).toEqual([]);
  });

  it.each([
    ["", ["NotFoundPage.title"]],
    ["/reports", ["NotFoundPage.title"]],
    ["/reports/2026", ["NotFoundPage.title"]],
    ["/records", ["NotFoundPage.title"]],
    ["/settings/colours", ["NavigationBar.settings", "NotFoundPage.title"]],
    ["/wiki/old-page", ["NavigationBar.wiki", "NotFoundPage.title"]],
    [`/records/deal/${RECORD_ID}/files`, ["RecordModel.records", "NotFoundPage.title"]],
  ])("names the page of an address that does not exist, %s", (path, names) => {
    show(path, { page: <RecordUnavailableBreadcrumb kind="missing" /> });

    expect(pathInTopBar()).toEqual(names);
    expect(container.querySelector("[data-entity-crumb-loading]")).toBeNull();
    expect(pageHeadings()).toEqual([]);
  });

  it("lets search, Mate and New work on a page that cannot be shown", () => {
    show("/records/deal", { page: <RecordUnavailableBreadcrumb kind="missing" /> });

    expect(route.registerRoute).toHaveBeenCalledWith("/records/deal");
  });

  it("takes the heading back as soon as the page can be shown", () => {
    show("/dashboard", { page: <RecordUnavailableBreadcrumb kind="missing" /> });
    act(() => root.render(<AppTopBar operatorConsoleVisible />));

    expect(pageHeadings()).toEqual(["NavigationBar.dashboard"]);
  });

  it("keeps the current page the last part of the breadcrumb", () => {
    show("/settings/members");

    const heading = container.querySelector("h1");
    expect(heading?.parentElement?.matches("li:last-child")).toBe(true);
    expect(heading?.querySelector("[aria-current='page']")?.textContent).toBe("SettingsNav.members");
    expect(container.querySelector("li:first-child a")?.getAttribute("href")).toBe("/settings/profile");
  });

  it("draws the part before the page as an arrow on a phone and still says its name", () => {
    show("/settings/members");

    const [back, current] = container.querySelectorAll("header li:not([role='presentation'])");
    const arrow = back.querySelector("a > svg");
    expect(arrow?.getAttribute("aria-hidden")).toBe("true");
    expect(arrow?.classList).toContain("sm:hidden");
    expect(back.querySelector("a > span")?.className).toContain("max-sm:sr-only");
    expect(spokenText(back)).toBe("NavigationBar.settings");
    expect(current.querySelector("svg")).toBeNull();
    expect(current.innerHTML).not.toContain("sr-only");
  });

  it.each([
    ["/settings/profile", true],
    ["/operator/overview", true],
    ["/settings/members", false],
    [`/records/deal/${RECORD_ID}`, false],
  ])("leaves the arrow out on a phone when it leads to the open page, %s", (path, leftOut) => {
    show(path, { identity: path.startsWith("/records") ? recordIdentity() : undefined });

    const [back, current] = container.querySelectorAll("header li:not([role='presentation'])");
    expect(back.querySelector("a")).not.toBeNull();
    expect(back.classList.contains("max-sm:hidden")).toBe(leftOut);
    expect(current.classList.contains("max-sm:hidden")).toBe(false);
  });

  it("keeps the way back from a list in the data model and from a conversation", () => {
    const list = { ...recordIdentity(), record: undefined };
    show("/configure", { identity: { ...list, key: "configure" } });
    expect(container.querySelector("header li")?.classList).not.toContain("max-sm:hidden");

    show("/inbox", {
      identity: { ...list, scope: "inbox", key: "thread", title: "Anna Schmidt", avatarKind: "messaging" },
      search: "threadId=thread",
    });
    expect(container.querySelector("header li")?.classList).not.toContain("max-sm:hidden");
  });
});
