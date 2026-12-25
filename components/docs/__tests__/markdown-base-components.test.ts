import type { AnchorHTMLAttributes, HTMLAttributes, ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => createElement("a", props, children),
  usePathname: () => "/docs",
}));

import { AppLink } from "@/components/shared/app-link";
import { markdownBaseComponents } from "../markdown-base-components";

describe("inline link appearance", () => {
  it("keeps inline AppLinks in the surrounding text color", () => {
    const html = renderToStaticMarkup(
      createElement(AppLink, { appearance: "inline", href: "/docs", inheritSize: true }, "Read more"),
    );

    expect(html).toContain('class="inline-link [font-size:inherit]"');
    expect(html).not.toContain("text-primary");
  });

  it("uses the same inline appearance for Markdown links", () => {
    const MarkdownLink = markdownBaseComponents.a as (props: AnchorHTMLAttributes<HTMLAnchorElement>) => ReactNode;
    const html = renderToStaticMarkup(createElement(MarkdownLink, { href: "/docs" }, "Markdown guide"));

    expect(html).toContain("inline-link");
    expect(html).not.toContain("text-primary");
    expect(html).not.toContain("decoration-current");
  });
});

describe("long texts", () => {
  it.each(["p", "ul", "ol"] as const)("sets <%s> in the same size, line height and measure", (tag) => {
    const Text = markdownBaseComponents[tag] as (props: HTMLAttributes<HTMLElement>) => ReactNode;

    expect(renderToStaticMarkup(createElement(Text, null, "Text"))).toBe(
      `<${tag} class="max-w-[59ch] text-base/7">Text</${tag}>`,
    );
  });
});
