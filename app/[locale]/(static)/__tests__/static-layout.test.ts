import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { jsx } from "react/jsx-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: { APP_MODE: "cloud", VERCEL_ENV: undefined as string | undefined },
  setRequestLocale: vi.fn(),
}));

vi.mock("@/env", () => ({ env: state.env }));
vi.mock("@vercel/analytics/next", () => ({
  Analytics: () => jsx("script", { src: "/_vercel/insights/script.js" }),
}));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("next-intl/server", () => ({ setRequestLocale: state.setRequestLocale }));
vi.mock("@/components/acquisition/lemon-squeezy-affiliate-script", () => ({
  LemonSqueezyAffiliateScript: () => jsx("template", { "data-lemon-squeezy-affiliate": "" }),
}));
vi.mock("@/components/acquisition/campaign-link-carrier", () => ({ CampaignLinkCarrier: () => null }));
vi.mock("@/app/components/navigation/marketing-shell", () => ({
  MarketingShell: ({ children, githubStars }: { children: ReactNode; githubStars?: number | null }) =>
    jsx("div", { children, "data-github-stars": String(githubStars) }),
}));
vi.mock("@/components/marketing/github-stars", () => ({ getGithubStarCount: () => Promise.resolve(221) }));
vi.mock("next/navigation", () => ({
  notFound: (): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

import StaticLayout, { revalidate } from "../layout";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

async function render() {
  const element = await StaticLayout({
    children: jsx("main", { children: "docs page" }),
    params: Promise.resolve({ locale: "en" }),
  });
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  state.env.APP_MODE = "cloud";
  state.env.VERCEL_ENV = undefined;
});

describe("StaticLayout rendering", () => {
  it("renders from the URL locale alone, so every marketing page can be prerendered and cached", async () => {
    await render();

    expect(state.setRequestLocale).toHaveBeenCalledWith("en");
    expect(revalidate).toBe(86400);
  });

  it("hands the cached GitHub star count to the navbar", async () => {
    expect(await render()).toContain('data-github-stars="221"');
  });

  it("answers an app-only locale with a 404 instead of rendering marketing content", async () => {
    await expect(StaticLayout({ children: null, params: Promise.resolve({ locale: "ja" }) })).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
  });

  it.each(CONTENT_LOCALES)("renders marketing content for %s, a full content locale", async (locale) => {
    const element = await StaticLayout({
      children: jsx("main", { children: "page" }),
      params: Promise.resolve({ locale }),
    });
    expect(renderToStaticMarkup(element)).toContain("page");
    expect(state.setRequestLocale).toHaveBeenCalledWith(locale);
  });

  it("renders the shell for a partial marketing locale and leaves page scope to each page", async () => {
    const element = await StaticLayout({
      children: jsx("main", { children: "page" }),
      params: Promise.resolve({ locale: "fr" }),
    });
    expect(renderToStaticMarkup(element)).toContain("page");
    expect(state.setRequestLocale).toHaveBeenCalledWith("fr");
  });
});

describe("StaticLayout scripts", () => {
  it("requests Vercel's insights script on the production deployment of the cloud app", async () => {
    state.env.VERCEL_ENV = "production";

    expect(await render()).toContain("/_vercel/insights/script.js");
  });

  it.each(["preview", "development"])("does not count visits of a %s deployment", async (environment) => {
    state.env.VERCEL_ENV = environment;
    const html = await render();

    expect(html).toContain("docs page");
    expect(html).not.toContain("/_vercel/insights/script.js");
  });

  it("does not request the insights script from a cloud build served outside Vercel", async () => {
    const html = await render();

    expect(html).toContain("docs page");
    expect(html).not.toContain("/_vercel/insights/script.js");
    expect(html).toContain("data-lemon-squeezy-affiliate");
    expect(html).not.toContain("https://lmsqueezy.com/affiliate.js");
  });

  it("requests neither cloud script on a self-hosted instance", async () => {
    state.env.APP_MODE = "self-hosted";
    state.env.VERCEL_ENV = "production";
    const html = await render();

    expect(html).not.toContain("/_vercel/insights/script.js");
    expect(html).not.toContain("lmsqueezy");
    expect(html).not.toContain("data-lemon-squeezy-affiliate");
  });
});
