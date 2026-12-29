import { readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { buildAppTopbarCrumbs } from "@/app/components/app-topbar-crumbs";

import { REPO_ROOT, readSourceText, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const PROTECTED = "app/[locale]/(protected)";
const WORKSPACE = `${PROTECTED}/w/[workspace]`;
const SHELL_AREAS = [WORKSPACE, `${PROTECTED}/operator`];

const PAGES_WITH_THEIR_OWN_HEADING = [
  "/[[...missing]]",
  "/legal-update",
  "/onboarding/wizard",
  "/subscription-expired",
  "/test/overlays",
];
const REDIRECTS = ["/routines", "/settings/api-keys", "/settings/booking", "/settings/channels"];

function source(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

function shellFiles(matches: (path: string) => boolean): string[] {
  return SHELL_AREAS.flatMap((area) => walkFiles(join(REPO_ROOT, area), matches)).map((path) =>
    relative(REPO_ROOT, path).split(sep).join("/"),
  );
}

function routeOf(pagePath: string): string {
  const segments = relative(pagePath.startsWith(WORKSPACE) ? WORKSPACE : PROTECTED, dirname(pagePath)).split(sep);
  return `/${segments.filter((segment) => !segment.startsWith("(")).join("/")}`;
}

describe("signed-in page headings", () => {
  it("names every page of the app in the top bar", () => {
    const unnamed = shellFiles((path) => path.endsWith(`${sep}page.tsx`))
      .map(routeOf)
      .filter((route) => buildAppTopbarCrumbs(`/en${route}`, (key) => key, null, null, true).crumbs.length === 0);

    expect(unnamed.sort()).toEqual([...PAGES_WITH_THEIR_OWN_HEADING, "/routines"].sort());
  });

  it("keeps the old addresses as redirects", () => {
    for (const route of REDIRECTS) {
      const page = shellFiles((path) => path.endsWith(`${sep}page.tsx`)).find((path) => routeOf(path) === route);
      expect(source(page ?? ""), route).toMatch(/redirect\(/u);
    }
  });

  it(
    "leaves the first-level heading of these pages to the top bar",
    () => {
      const own = shellFiles((path) => path.endsWith(".tsx") && !path.includes("__tests__")).filter((path) =>
        /<h1\b|"h1"/u.test(readSourceText(join(REPO_ROOT, path))),
      );

      expect(own).toEqual([]);
      expect(source("app/components/app-topbar.tsx")).toContain("<h1");
      for (const frame of [
        "app/components/shell-header.tsx",
        "components/shared/page-container.tsx",
        "components/shared/locked-feature-overlay.tsx",
        "components/shared/upsell-card.tsx",
        "components/page-state/page-state.tsx",
      ])
        expect(source(frame), frame).not.toMatch(/<h1\b|"h1"/u);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("keeps the breadcrumb items direct children of their list", () => {
    const topbar = source("app/components/app-topbar.tsx");
    const list = topbar.slice(topbar.indexOf("<BreadcrumbList"), topbar.indexOf("</BreadcrumbList>"));

    expect(list).toContain("<Fragment key={i}>");
    expect(list).not.toMatch(/<span key=/u);
  });

  it("places the desktop sidebar in a labelled landmark", () => {
    expect(source("components/ui/sidebar.tsx")).toMatch(/<aside\s+aria-label=\{t\("Common\.sidebar\.title"\)\}/u);
  });
});
