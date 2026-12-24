import type { ReactElement } from "react";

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
  return { AppLink: (props: Record<string, unknown>) => createElement("a", props) };
});

import { NotFoundPageView } from "../not-found-page-view";

describe("NotFoundPageView", () => {
  it("declares noindex itself, because Vercel's not-found render omits the directive next start adds", async () => {
    const html = renderToStaticMarkup((await NotFoundPageView()) as ReactElement);

    expect(html).toContain('<meta content="noindex" name="robots"/>');
    expect(html).toContain("<title>NotFoundPage.documentTitle</title>");
  });

  it.each(APP_LOCALES)("calls the page the same on the page and in the tab in %s", (locale) => {
    const { NotFoundPage } = JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", `${locale}.json`), "utf8")) as {
      NotFoundPage: Record<string, string>;
    };

    expect(`${NotFoundPage.title} | Customermates`).toBe(NotFoundPage.documentTitle);
  });
});
