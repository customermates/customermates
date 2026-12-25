import type { ReactElement, ReactNode } from "react";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { APP_LOCALES } from "@/i18n/locale-registry";
import { REPO_ROOT } from "@/tests/conventions/walk";

vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock("@/components/shared/app-link", async () => {
  const { createElement } = await import("react");
  return {
    AppLink: ({ children, href }: { children?: ReactNode; href: string }) => createElement("a", { href }, children),
  };
});

import { NotFoundPageView } from "../not-found-page-view";

async function render(props?: Parameters<typeof NotFoundPageView>[0]): Promise<string> {
  return renderToStaticMarkup((await NotFoundPageView(props)) as ReactElement);
}

describe("NotFoundPageView", () => {
  it.each(["card", "marketing"] as const)(
    "declares noindex itself in the %s look, because Vercel's not-found render omits the directive next start adds",
    async (variant) => {
      const html = await render({ variant });

      expect(html).toContain('<meta content="noindex" name="robots"/>');
      expect(html).toContain("<title>NotFoundPage.documentTitle</title>");
    },
  );

  it.each([
    ["card", /<a href="\/dashboard"[^>]*>NotFoundPage\.dashboardLabel/u],
    ["marketing", /<a href="\/"[^>]*>NotFoundPage\.ctaLabel/u],
  ] as const)("says 404, what happened and the way on as %s", async (variant, wayOn) => {
    const html = await render({ variant });

    expect(html).toContain(">404<");
    expect(html.match(/<h1\b/gu)).toHaveLength(1);
    expect(html).toContain("NotFoundPage.title</h1>");
    expect(html).toContain("NotFoundPage.body");
    expect(html).toMatch(wayOn);
  });

  it("opens the public page like any page head: at the left, with the way to a person as second button", async () => {
    const html = await render({ variant: "marketing" });

    expect(html).toContain('data-align="start"');
    expect(html).not.toContain("text-center");
    expect(html).toMatch(/<a href="\/contact"[^>]*>Common\.actions\.contact/u);
  });

  it.each(APP_LOCALES)("calls the page the same on the page and in the tab in %s", (locale) => {
    const { NotFoundPage } = JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", `${locale}.json`), "utf8")) as {
      NotFoundPage: Record<string, string>;
    };

    expect(`${NotFoundPage.title} | Customermates`).toBe(NotFoundPage.documentTitle);
  });
});
