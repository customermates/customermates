import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "./walk";

const WORKSPACE = "app/[locale]/(protected)/w/[workspace]";

const HEADED_PAGES = [
  [`${WORKSPACE}/dashboard/page.tsx`, 'heading={t("NavigationBar.dashboard")}'],
  [`${WORKSPACE}/wiki/page.tsx`, 'heading={t("NavigationBar.wiki")}'],
  [`${WORKSPACE}/trash/page.tsx`, 'heading={t("NavigationBar.trash")}'],
  [`${WORKSPACE}/settings/(workspace)/members/page.tsx`, 'heading={t("SettingsNav.members")}'],
  [`${WORKSPACE}/settings/(workspace)/roles/page.tsx`, 'heading={t("SettingsNav.roles")}'],
  [`${WORKSPACE}/records/[typeId]/components/records-page-view.tsx`, '<h1 className="sr-only">'],
  [`${WORKSPACE}/records/[typeId]/components/record-detail-page.tsx`, '<h1 className="sr-only">{name}</h1>'],
  [`${WORKSPACE}/configure/components/configure-page-view.tsx`, '<h1 className="sr-only">'],
  [`${WORKSPACE}/automations/components/automations-page-view.tsx`, '<h1 className="sr-only">'],
] as const;

function source(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

describe("signed-in page headings", () => {
  it("renders a page heading, visually hidden where the design shows none", () => {
    expect(source("components/shared/page-container.tsx")).toContain('<h1 className="sr-only">{heading}</h1>');
    for (const [path, heading] of HEADED_PAGES) expect(source(path), path).toContain(heading);
  });

  it("keeps the app shell free of a second page heading", () => {
    expect(source("app/components/app-topbar.tsx")).not.toContain("<h1");
    expect(source("app/components/shell-header.tsx")).not.toContain("<h1");
  });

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
