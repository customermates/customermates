import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { prepareDestination } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it } from "vitest";

import { TRAILING_PUNCTUATION_REDIRECT } from "../trailing-punctuation-redirect";

function target(path: string): string | null {
  const params = getPathMatch(TRAILING_PUNCTUATION_REDIRECT.source, { strict: true })(path);
  if (!params) return null;
  return prepareDestination({
    appendParamsToQuery: false,
    destination: TRAILING_PUNCTUATION_REDIRECT.destination,
    params,
    query: {},
  }).newUrl;
}

describe("addresses another page linked together with the sentence's punctuation", () => {
  it.each([
    ["/en/pricing;", "/en/pricing"],
    ["/pricing).", "/pricing"],
    ["/de/blog/open-source-crm,", "/de/blog/open-source-crm"],
    ["/en]", "/en"],
  ])("leads %s to %s", (path, page) => {
    expect(target(path)).toBe(page);
  });

  it.each([
    "/en/pricing",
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
