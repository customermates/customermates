import type { ReactNode } from "react";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const page = vi.hoisted(() => ({ locale: "en" }));

function frontmatter(collection: string) {
  return {
    getPage: ([slug]: string[], locale: string) => {
      const source = readFileSync(join(process.cwd(), "content", collection, locale, `${slug}.mdx`), "utf8");
      return { data: parse(/^---\n(.*?)\n---/su.exec(source)?.[1] ?? "") as { title: string } };
    },
  };
}

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve(page.locale),
  getTranslations: (namespace: string) => {
    const messages: unknown = JSON.parse(
      readFileSync(join(process.cwd(), "i18n", "locales", `${page.locale}.json`), "utf8"),
    );
    return Promise.resolve(createTranslator({ locale: page.locale, messages, namespace } as never));
  },
}));
vi.mock("@/core/fumadocs/source", () => ({
  automationSource: frontmatter("automation"),
  blogPostsSource: frontmatter("blog-posts"),
  forSource: frontmatter("for"),
}));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { OverviewLinks } from "../overview-links";

async function links(locale: string, path: string, relatedHrefs: string[] = []) {
  page.locale = locale;
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await OverviewLinks({ path, relatedHrefs }));
  return [...host.querySelectorAll("a")].map((link) => [link.getAttribute("href"), link.textContent]);
}

describe("the links from a page to its overview", () => {
  it("names each overview by the short title of its page", async () => {
    expect(await links("en", "/compare/pipedrive-alternative")).toEqual([
      ["/compare", "CRM alternatives"],
      ["/blog/crm-comparison", "CRM Comparison Chart"],
    ]);
    expect(await links("de", "/features/api")).toEqual([["/n8n-crm", "n8n CRM-Integration"]]);
    expect(await links("fr", "/for/agencies")).toEqual([["/for", "Solutions CRM par équipe et par usage"]]);
  });

  it.each(CONTENT_LOCALES)("gives two overviews on one page two names in %s", async (locale) => {
    const names = (await links(locale, "/compare/pipedrive-alternative")).map(([, name]) => name?.toLowerCase());

    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  });

  it("does not repeat a page that already stands among the related pages", async () => {
    expect(await links("en", "/compare/hubspot-vs-monday", ["/blog/crm-comparison"])).toEqual([
      ["/compare", "CRM alternatives"],
    ]);
  });

  it("shows nothing on a page without an overview", async () => {
    expect(await links("en", "/blog/crm-cost")).toEqual([]);
  });
});
