import type { ReactNode } from "react";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import de from "@/i18n/locales/de.json";

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("de"),
  getTranslations: () => Promise.resolve(createTranslator({ locale: "de", messages: de } as never)),
}));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { Breadcrumbs } from "../breadcrumbs";

const host = document.createElement("div");

beforeAll(async () => {
  const items = [
    { name: "Blog", path: "/blog" },
    { name: "CRM für Berater & Agenturen", path: "/blog/crm-for-consultants" },
  ];
  host.innerHTML = renderToStaticMarkup(await Breadcrumbs({ items }));
});

describe("the path above an article", () => {
  it("names the same pages in the same order as the structured data", () => {
    const schema = JSON.parse(host.querySelector("script")?.textContent ?? "") as {
      itemListElement: { item: string; name: string; position: number }[];
    };
    const pages = schema.itemListElement.map(({ item, name, position }) => [position, name, new URL(item).pathname]);

    expect(pages).toEqual([
      [1, "Startseite", "/de"],
      [2, "Blog", "/de/blog"],
      [3, "CRM für Berater & Agenturen", "/de/blog/crm-for-consultants"],
    ]);
    expect([...host.querySelectorAll("li")].map((item) => item.firstElementChild?.textContent)).toEqual(
      pages.map(([, name]) => name),
    );
  });

  it("links every page above and marks the page itself", () => {
    const links = [...host.querySelectorAll("a")].map((link) => [link.getAttribute("href"), link.textContent]);

    expect(links).toEqual([
      ["/", "Startseite"],
      ["/blog", "Blog"],
    ]);
    expect(host.querySelector('[aria-current="page"]')?.textContent).toBe("CRM für Berater & Agenturen");
    expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe("Brotkrümelnavigation");
  });
});
