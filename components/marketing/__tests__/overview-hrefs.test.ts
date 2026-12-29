import { describe, expect, it } from "vitest";

import { overviewHrefs } from "../overview-hrefs";

describe("overview links", () => {
  it("leads every comparison to the list and to the comparison of all systems", () => {
    expect(overviewHrefs("/compare/pipedrive-alternative")).toEqual(["/compare", "/blog/crm-comparison"]);
  });

  it("leads every audience page and the articles for audiences to the list", () => {
    expect(overviewHrefs("/for/agencies")).toEqual(["/for"]);
    for (const article of ["best-crm-startups", "crm-for-independent-consultants", "crm-for-small-business"])
      expect(overviewHrefs(`/blog/${article}`), article).toEqual(["/for"]);
  });

  it("adds nothing to a page without an overview", () => {
    expect(overviewHrefs("/blog/crm-cost")).toEqual([]);
    expect(overviewHrefs("/features/pipeline")).toEqual([]);
  });
});
