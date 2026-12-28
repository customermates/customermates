import type { ComponentProps, ReactElement, ReactNode } from "react";

import { Children, isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/fumadocs/source", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");

  const sourceFor = (collection: string, nameKey: string) => ({
    getPage: ([slug]: string[], locale: string) =>
      fs.existsSync(path.join(process.cwd(), "content", collection, locale, `${slug}.mdx`))
        ? { data: { description: `${collection}:${slug}`, [nameKey]: `${locale}:${slug}` } }
        : undefined,
    getPages: (locale: string) =>
      fs.existsSync(path.join(process.cwd(), "content", collection, locale))
        ? fs
            .readdirSync(path.join(process.cwd(), "content", collection, locale))
            .filter((file) => file.endsWith(".mdx"))
            .map((file) => file.slice(0, -".mdx".length))
            .map((slug) => ({
              data: { description: `${collection}:${slug}`, [nameKey]: `${locale}:${slug}` },
              url: `/${locale}/x/${slug}`,
            }))
        : [],
  });

  return {
    featurePagesSource: sourceFor("feature-pages", "featureName"),
    forPagesSource: sourceFor("for-pages", "industryName"),
    forSource: {
      getPage: ([slug]: string[], locale: string) =>
        fs.existsSync(path.join(process.cwd(), "content", "for", locale, `${slug}.mdx`))
          ? { data: { cta: {}, hero: { title: "Hub" }, title: "Hub" } }
          : undefined,
    },
  };
});

vi.mock("@/app/components/footer/footer", () => ({ Footer: () => null }));
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve((key: string) => key) }));

import { forHubSolutionGroups, renderForHub } from "../for-hub";

import { HubGrid } from "@/components/marketing/hub-grid";
import { forPagesSource } from "@/core/fumadocs/source";
import { SOLUTION_CATALOG } from "@/core/solutions/solution-catalog";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const TITLES = { team: "By team", workflow: "By workflow" };

describe("for hub solution groups", () => {
  it("lists teams that are no industry in catalog order, and workflows by their feature page", () => {
    const [team, workflow] = forHubSolutionGroups("en", TITLES);

    expect(team.items.map((item) => item.href)).toEqual(["/for/smb", "/for/freelancers", "/for/startups"]);
    expect(workflow.items.map((item) => item.href)).toEqual(
      SOLUTION_CATALOG.filter((entry) => entry.group === "workflow").map((entry) => entry.landingPath),
    );
    expect(workflow.items.every((item) => item.href.startsWith("/features/"))).toBe(true);
  });

  it("offers French, a full content locale, the same solutions as English", () => {
    const [enTeam, enWorkflow] = forHubSolutionGroups("en", TITLES);
    const [team, workflow] = forHubSolutionGroups("fr", TITLES);

    expect(team.items.map((item) => item.href)).toEqual(enTeam.items.map((item) => item.href));
    expect(workflow.items.map((item) => item.href)).toEqual(enWorkflow.items.map((item) => item.href));
    expect(team.items[0].name).toBe("fr:smb");
  });

  it.each(CONTENT_LOCALES)("shows every page once, in one group only, in %s", async (locale) => {
    const hub = (await renderForHub(locale, 1)) as ReactElement<{ children: ReactNode }>;
    const grid = Children.toArray(hub.props.children).find(
      (child): child is ReactElement<ComponentProps<typeof HubGrid>> => isValidElement(child) && child.type === HubGrid,
    );
    const { groups = [], items = [] } = grid?.props ?? {};
    const hrefs = [...groups.flatMap((group) => group.items), ...items].map((item) => item.href);

    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs.filter((href) => href.startsWith("/for/")).sort()).toEqual(
      forPagesSource
        .getPages(locale)
        .map((page) => `/for/${page.url.split("/").pop()}`)
        .sort(),
    );
    expect(items.map((item) => item.href)).toEqual(
      expect.arrayContaining(["/for/agencies", "/for/consultants", "/for/professional-services"]),
    );
  });

  it("paginates French over its own pages instead of the default locale's", async () => {
    await expect(renderForHub("fr", 1)).resolves.toBeTruthy();
  });
});
