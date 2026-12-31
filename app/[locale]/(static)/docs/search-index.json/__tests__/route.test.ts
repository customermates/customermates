import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: string }) => Promise.resolve((key: string) => `${locale}:${key}`),
}));
vi.mock("@/features/docs/docs-search-index", () => ({
  docsSearchIndex: (_locale: string, label: (key: string) => string) => [{ name: label("DocsSidebar.webhooks") }],
}));

import { dynamicParams, generateStaticParams, GET } from "../route";

import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const ask = (locale: string) => GET(new Request("https://crm.example.com"), { params: Promise.resolve({ locale }) });

describe("the address of the search index", () => {
  it("answers in the language of the address and stays out of the search engines", async () => {
    const response = await ask("de");

    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await response.json()).toEqual([{ name: "de:DocsSidebar.webhooks" }]);
  });

  it("exists for the languages of the docs and for no other", async () => {
    expect(generateStaticParams()).toEqual(CONTENT_LOCALES.map((locale) => ({ locale })));
    expect(dynamicParams).toBe(false);
    await expect(ask("xx")).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });
});
