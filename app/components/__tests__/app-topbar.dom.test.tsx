import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RuntimeIdentity } from "@/components/layout/layout.store";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OPERATOR_SUBROUTES } from "../navigation/operator-sections";
import { SETTINGS_SECTIONS } from "../navigation/settings-sections";

const route = vi.hoisted(() => ({
  pathname: "/en/w/acme/dashboard",
  search: "",
  identity: null as RuntimeIdentity | null,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(route.search),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    recordWorkspaceStore: { routeReady: () => true },
    layoutStore: { runtimeIdentity: route.identity },
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, ...props }: { children?: ReactNode; href: string }) => (
    <a {...props} href={href}>
      {children}
    </a>
  ),
}));
vi.mock("../topbar-actions-context", () => ({ useTopBarActions: () => ({ actions: null, override: null }) }));
vi.mock("../shell-header", () => ({
  ShellHeader: ({ children }: { children?: ReactNode }) => <header>{children}</header>,
}));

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
  { identity = null, search = "" }: { identity?: RuntimeIdentity | null; search?: string } = {},
) {
  route.pathname = path.startsWith("/operator") ? `/en${path}` : `/en/w/acme${path}`;
  route.identity = identity;
  route.search = search;
  act(() => root.render(<AppTopBar key={crypto.randomUUID()} operatorConsoleVisible />));
}

function spokenText(element: Element) {
  const spoken = element.cloneNode(true) as Element;
  for (const hidden of spoken.querySelectorAll("[aria-hidden='true']")) hidden.remove();
  return spoken.textContent;
}

function pageHeadings() {
  return [...container.querySelectorAll("h1")].map(spokenText);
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

  it("leaves the heading to a page that names itself", () => {
    show(`/records/deal/${RECORD_ID}`, { identity: recordIdentity({ headedByPage: true, title: "Page not found" }) });

    expect(container.textContent).toContain("Page not found");
    expect(pageHeadings()).toEqual([]);
  });

  it("keeps the current page a truncated part of the breadcrumb", () => {
    show("/settings/members");

    const heading = container.querySelector("h1");
    const current = heading?.querySelector("[aria-current='page']");
    expect(heading?.parentElement?.matches("li:last-child")).toBe(true);
    expect(heading?.className.split(" ")).toContain("min-w-0");
    expect(current?.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "truncate"]));
    expect(container.querySelector("li:first-child a")?.getAttribute("href")).toBe("/settings/profile");
  });
});
