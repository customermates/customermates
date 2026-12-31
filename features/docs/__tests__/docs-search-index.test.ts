import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/fumadocs/source", () => ({
  apiDocsSource: {
    getPages: () => [
      { data: { _openapi: { route: "/v1/data-views/pin", tag: "data-views" }, title: "Pin a tab" }, slugs: ["pinTab"] },
    ],
  },
}));

vi.mock("@/features/mcp-tools/raw-docs-manifest", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rawDocsManifest: () => ({
    docs: {
      de: {
        "app-records": {
          content: [
            "---",
            'title: "CRM-Datensätze"',
            "---",
            "",
            "## Wie importiere ich? [#how-do-i-import]",
            "",
            "```",
            "## kein Titel",
            "```",
            "",
            "#### `query_crm_records`",
          ].join("\n"),
          description: "",
          title: "CRM-Datensätze",
        },
      },
    },
  }),
}));

import { docsSearchIndex } from "../docs-search-index";

describe("the search index of the docs", () => {
  const index = docsSearchIndex("de", (key) => `[${key}]`);
  const entry = (path: string) => index.find((candidate) => candidate.path === path);

  it("holds a page with its name in the list, its title and its headings under the anchors of the page", () => {
    expect(entry("/docs/app-records")).toEqual({
      headings: [
        { anchor: "how-do-i-import", title: "Wie importiere ich?" },
        { anchor: "query_crm_records", title: "query_crm_records" },
      ],
      kind: "guide",
      name: "[DocsSidebar.appRecords]",
      path: "/docs/app-records",
      title: "CRM-Datensätze",
    });
  });

  it("holds an endpoint with the title of its group, its operation name and its path", () => {
    expect(entry("/docs/openapi/pinTab")).toEqual({
      group: "Data views",
      kind: "endpoint",
      name: "Pin a tab",
      path: "/docs/openapi/pinTab",
      terms: "pinTab /v1/data-views/pin",
    });
  });

  it("holds the pages of the list that have no text of their own", () => {
    expect(entry("/docs/openapi")).toMatchObject({ kind: "guide", name: "[DocsSidebar.openapi]" });
  });
});
