import { describe, expect, it } from "vitest";

import { decodePathname, matchesAny, routePatterns } from "../route-patterns";

const PATTERNS = routePatterns(["/", "/pricing", "/blog/:slug", "/file.name"], ["sv", "da"]);

describe("route patterns", () => {
  it("knows a route with and without a locale, with a slash at the end and in any case", () => {
    for (const pathname of ["/", "/sv", "/da/", "/pricing", "/pricing/", "/sv/pricing", "/DA/Pricing"])
      expect(matchesAny(PATTERNS, pathname), pathname).toBe(true);
  });

  it("lets a parameter stand for one part of the address", () => {
    expect(matchesAny(PATTERNS, "/blog/first-post")).toBe(true);
    expect(matchesAny(PATTERNS, "/sv/blog/first-post/")).toBe(true);
    expect(matchesAny(PATTERNS, "/blog")).toBe(false);
    expect(matchesAny(PATTERNS, "/blog/first-post/comments")).toBe(false);
  });

  it("refuses other locales, other routes and signs that only a pattern would read", () => {
    for (const pathname of ["/fr/pricing", "/pricing/more", "/more/pricing", "/file-name", "/fr"])
      expect(matchesAny(PATTERNS, pathname), pathname).toBe(false);
  });
});

describe("decoding an address", () => {
  it("reads escaped signs part by part and answers with nothing when it cannot", () => {
    expect(decodePathname("/sv/caf%C3%A9/a%20b")).toBe("/sv/café/a b");
    expect(decodePathname("/sv/%E0%A4%A")).toBeNull();
  });
});
