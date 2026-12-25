import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: string }) =>
    Promise.resolve((key: string, { page }: { page: number }) => `${key} ${page} in ${locale}`),
}));
vi.mock("@/core/fumadocs/route-source-map", () => {
  const source = { getPage: () => ({ data: { description: "About the list", title: "The list" } }) };
  return { ROUTE_SOURCE_MAP: { "/compare": { path: ["compare"], source } } };
});

import { env } from "@/env";
import { generateHubMetadata } from "@/core/seo/hub-metadata";

describe("generateHubMetadata", () => {
  it("carries the texts of the content page on the first page and lets it be indexed", async () => {
    const metadata = await generateHubMetadata("/compare", "de", 1);

    expect(metadata.openGraph?.title).toBe("The list");
    expect(metadata.description).toBe("About the list");
    expect(metadata.alternates?.canonical).toBe(`${env.BASE_URL}/de/compare`);
    expect(metadata.robots).toBeUndefined();
  });

  it("names every later page and keeps it out of the index", async () => {
    const metadata = await generateHubMetadata("/compare", "de", 2);

    expect(metadata.openGraph?.title).toBe("The list - Common.pageNumber 2 in de");
    expect(metadata.description).toBe("About the list - Common.pageNumber 2 in de");
    expect(metadata.alternates?.canonical).toBe(`${env.BASE_URL}/de/compare/page/2`);
    expect(metadata.robots).toEqual({ follow: true, index: false });
  });
});
