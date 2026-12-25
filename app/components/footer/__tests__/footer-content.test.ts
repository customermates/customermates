import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock("../footer-privacy-choices", () => ({ FooterPrivacyChoices: () => null }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));

import { FooterContent } from "../footer-content";

const BADGE_HOSTS = ["uneed.best", "b.sf-syn.com", "twelve.tools", "wired.business", "startupfa.me", "open-launch.com"];

function footerMarkup(appMode: "cloud" | "self-hosted", directoryListings = true) {
  return renderToStaticMarkup(createElement(FooterContent, { appMode, directoryListings }));
}

describe("FooterContent", () => {
  it("loads no third-party badge images on a self-hosted instance", () => {
    const markup = footerMarkup("self-hosted");

    for (const host of BADGE_HOSTS) expect(markup, host).not.toContain(host);
  });

  it("links no directory outside the homepage", () => {
    const markup = footerMarkup("cloud", false);

    for (const host of [...BADGE_HOSTS, "viesearch.com"]) expect(markup, host).not.toContain(host);
    expect(footerMarkup("cloud")).toContain('href="https://viesearch.com/"');
  });

  it("links each directory once on cloud, however often its badge repeats in the moving row", () => {
    const markup = footerMarkup("cloud");
    const rail = markup.slice(markup.indexOf("footer-badges-track"), markup.indexOf("https://viesearch.com/"));
    const targets = [...rail.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((match) => match[1]);

    expect(targets).toContain("https://www.uneed.best/tool/customermates");
    expect(new Set(targets).size).toBe(targets.length);
    expect(rail.match(/<img\b/g)?.length).toBeGreaterThan(targets.length * 2);
  });

  it("stops the moving row for the keyboard and shows the badge whole, but moves nothing away under a click", () => {
    const styles = /<style>([^]*?)<\/style>/.exec(footerMarkup("cloud"))?.[1] ?? "";

    expect(styles).toMatch(/\.footer-badges-track:has\(:focus-visible\) \{\s*animation: none !important;/);
    expect(styles).toMatch(/\.footer-badges-mask:has\(:focus-visible\) \{\s*-webkit-mask-image: none;/);
    expect(styles).not.toContain(":focus-within");
  });

  it("passes no ranking credit to a directory that lists us without a link back", () => {
    const markup = footerMarkup("cloud");
    const relOf = (host: string) =>
      new RegExp(`<a\\b[^>]*href="https://(?:www\\.)?${host}[^>]*rel="([^"]*)"`).exec(markup)?.[1];

    expect(relOf("uneed\\.best")).toBe("nofollow noopener noreferrer");
    expect(relOf("sourceforge\\.net")).toBe("nofollow noopener noreferrer");
    expect(relOf("twelve\\.tools")).toBe("noopener noreferrer");
  });

  it("serves every badge image on cloud from the app's own origin", () => {
    const markup = footerMarkup("cloud");
    const sources = [...markup.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/g)].map((match) => match[1]);

    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) expect(src, src).toMatch(/^\/images\//);
  });
});
