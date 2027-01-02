import type { DocsSearchEntry } from "../docs-search";

import { describe, expect, it } from "vitest";

import { searchDocs } from "../docs-search";

const ENTRIES: DocsSearchEntry[] = [
  { kind: "endpoint", name: "List webhooks", path: "/docs/openapi/listWebhooks" },
  {
    headings: [
      { anchor: "forms", title: "Öffentliche Formulare" },
      { anchor: "share", title: "Kann ich eine Liste teilen?" },
    ],
    kind: "guide",
    name: "Datensätze",
    path: "/docs/app-records",
    title: "CRM-Datensätze, Listen und Ansichten",
  },
  {
    headings: ["one", "two", "three", "four"].map((anchor) => ({ anchor, title: `Retry ${anchor}` })),
    kind: "guide",
    name: "n8n",
    path: "/docs/n8n",
    title: "n8n: Webhooks und REST-API",
  },
  {
    headings: [{ anchor: "tool", title: "manage_data_views" }],
    kind: "guide",
    name: "Webhooks",
    path: "/docs/webhooks",
    title: "Webhooks: Signaturen",
  },
  {
    headings: [{ anchor: "roles", title: "Where do I find the list of roles?" }],
    kind: "guide",
    name: "Workspace",
    path: "/docs/app-company",
    title: "Workspace settings",
  },
  {
    group: "Roles",
    kind: "endpoint",
    name: "List roles",
    path: "/docs/openapi/listRoles",
    terms: "listRoles /v1/roles/list",
  },
  {
    group: "Data views",
    kind: "endpoint",
    name: "Pin a tab",
    path: "/docs/openapi/pinTab",
    terms: "pinTab /v1/data-views/pin",
  },
];

const paths = (query: string, first: "guide" | "endpoint" = "guide") =>
  searchDocs(ENTRIES, query, first)?.map(({ path }) => path);

describe("the search of the docs", () => {
  it("asks for something to look for, and says when nothing fits", () => {
    expect(searchDocs(ENTRIES, " - ", "guide")).toBeNull();
    expect(searchDocs(ENTRIES, "invoice", "guide")).toEqual([]);
  });

  it("puts the page with that name first, and the kind of page the reader looks at before the other", () => {
    expect(paths("webhooks")).toEqual(["/docs/webhooks", "/docs/n8n", "/docs/openapi/listWebhooks"]);
    expect(paths("webhooks", "endpoint")).toEqual(["/docs/openapi/listWebhooks", "/docs/webhooks", "/docs/n8n"]);
  });

  it("puts a page that has the words only in a heading last, whatever its kind", () => {
    expect(paths("list roles")).toEqual(["/docs/openapi/listRoles", "/docs/app-company"]);
    expect(paths("list roles", "endpoint")).toEqual(["/docs/openapi/listRoles", "/docs/app-company"]);
  });

  it("finds an endpoint by its group, its operation name and its path", () => {
    for (const query of ["data views", "pinTab", "/v1/data-views/pin"])
      expect(paths(query, "endpoint")?.[0], query).toBe("/docs/openapi/pinTab");
  });

  it("ranks the group of an endpoint below the title of another", () => {
    const named: DocsSearchEntry = { kind: "endpoint", name: "Read the data views", path: "/docs/openapi/readViews" };
    expect(searchDocs([...ENTRIES, named], "data views", "endpoint")?.map(({ path }) => path)).toEqual([
      "/docs/openapi/readViews",
      "/docs/openapi/pinTab",
      "/docs/webhooks",
    ]);
  });

  it("finds a page by one of its headings, whatever the case, the accents and the signs between the words", () => {
    expect(searchDocs(ENTRIES, "offentliche FORM", "guide")).toEqual([
      {
        ...ENTRIES[1],
        headings: [{ anchor: "forms", title: "Öffentliche Formulare" }],
        target: "/docs/app-records#forms",
      },
    ]);
    expect(paths("manage data-views")).toEqual(["/docs/webhooks"]);
  });

  it("finds Polish words that are typed without their signs", () => {
    const page: DocsSearchEntry = { kind: "guide", name: "Płatności", path: "/docs/payments" };
    expect(searchDocs([page], "platnosci", "guide")).toHaveLength(1);
    expect(searchDocs([page], "PŁATNOŚCI", "guide")).toHaveLength(1);
  });

  it("leads to the top of a page that has the words in its name, and to the heading of one that does not", () => {
    expect(searchDocs(ENTRIES, "workspace", "guide")?.[0].target).toBe("/docs/app-company");
    expect(searchDocs(ENTRIES, "retry", "guide")?.[0].target).toBe("/docs/n8n#one");
  });

  it("takes the words together from the name of the page and its heading, and leaves out a page that lacks one", () => {
    expect(searchDocs(ENTRIES, "datensätze teilen", "guide")?.[0].headings.map(({ anchor }) => anchor)).toEqual([
      "share",
    ]);
    expect(paths("datensätze signaturen")).toEqual([]);
  });

  it("names at most three headings of a page", () => {
    expect(searchDocs(ENTRIES, "retry", "guide")?.[0].headings).toHaveLength(3);
  });
});
