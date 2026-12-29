import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { prepareDestination } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it } from "vitest";

import { BROKEN_LINK_REDIRECTS } from "../broken-link-redirects";

function target(path: string): string | null {
  for (const { destination, source } of BROKEN_LINK_REDIRECTS) {
    const params = getPathMatch(source, { strict: true })(path);
    if (params) return prepareDestination({ appendParamsToQuery: false, destination, params, query: {} }).newUrl;
  }
  return null;
}

describe("addresses other sites link wrongly", () => {
  it.each([
    ["/openapi.json", "/v1/openapi.json"],
    ["/en/pricing;", "/en/pricing"],
    ["/pricing).", "/pricing"],
    ["/de/blog/open-source-crm,", "/de/blog/open-source-crm"],
    ["/en]", "/en"],
  ])("leads %s to %s", (path, page) => {
    expect(target(path)).toBe(page);
  });

  it.each([
    "/en/pricing",
    "/v1/openapi.json",
    "/en/raw/docs/mcp.md",
    "/images/light/customermates-square.svg",
    "/api/v1/records;",
    "/_next/static/chunk.",
    "//example.com;",
    "/\\example.com;",
    "/;",
  ])("leaves %s alone", (path) => {
    expect(target(path)).toBeNull();
  });
});
