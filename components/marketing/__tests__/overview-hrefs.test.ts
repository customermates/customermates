import { describe, expect, it } from "vitest";

import { overviewHrefs } from "../overview-hrefs";

describe("overview links", () => {
  it("leads every comparison to the list and to the comparison of all systems", () => {
    expect(overviewHrefs("/compare/pipedrive-alternative")).toEqual(["/compare", "/blog/crm-comparison"]);
    expect(overviewHrefs("/compare")).toEqual(["/blog/crm-comparison"]);
  });

  it("leads every audience page to the list, and the list to the articles for audiences", () => {
    expect(overviewHrefs("/for/agencies")).toEqual(["/for"]);
    for (const article of overviewHrefs("/for")) expect(overviewHrefs(article)).toEqual(["/for"]);
  });

  it("adds nothing to a page without an overview", () => {
    expect(overviewHrefs("/blog/crm-cost")).toEqual([]);
    expect(overviewHrefs("/features/pipeline")).toEqual([]);
  });
});
