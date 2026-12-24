import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { clientGraph, reachedBy } from "./client-graph";

// Every module reachable from a "use client" file is bundled into the browser, so one value import
// of a server-shaped module puts that module's whole dependency tree on a marketing page. Three
// landed that way at once: theme-switcher.tsx imported the Prisma `Theme` enum as a value and
// shipped the generated client plus the full database model-name table (70 KB) to every blog post;
// public-navbar.tsx wrapped itself in mobx-react-lite's observer() while reading no observable; and
// the marketing shell statically imported the docs sidebar so every non-docs page paid for it.
// None of them is visible in a diff, and all three survived a green suite.

const CLIENT_ENTRY_POINTS = [
  "app/layout.tsx",
  "app/providers.tsx",
  "app/not-found.tsx",
  "app/global-not-found.tsx",
  "app/root-document.tsx",
  "app/[locale]/not-found.tsx",
  "app/[locale]/layout.tsx",
  "app/[locale]/error.tsx",
  "app/[locale]/(static)/layout.tsx",
  "app/[locale]/(static)/page.tsx",
  "app/[locale]/(static)/contact/page.tsx",
  "app/[locale]/(static)/blog/[slug]/page.tsx",
  "app/[locale]/(static)/pricing/page.tsx",
  "app/[locale]/(static)/compare/[competitor]/page.tsx",
  "app/[locale]/(static)/for/[industry]/page.tsx",
];

const FORBIDDEN = [
  { id: "mobx", reason: "the marketing chrome reads no observable; drop observer() rather than shipping MobX" },
  {
    id: "mobx-react-lite",
    reason: "the marketing chrome reads no observable; drop observer() rather than shipping MobX",
  },
  {
    id: "generated/prisma",
    reason: "import the enum as a type and use its string literals; a value import ships the generated client",
  },
  {
    id: "core/observability/server.ts",
    reason: "server error reporting depends on the Workflow runtime and must stay out of the browser graph",
  },
  {
    id: "zod",
    reason:
      "schemas validate on the server; a browser check reuses the literals in ad-attribution.constants.ts instead of shipping Zod and its locale packs",
  },
];

const graph = clientGraph(CLIENT_ENTRY_POINTS);

describe("marketing client graph", () => {
  it("walks a graph that is neither empty nor the whole repository", () => {
    expect(graph.files.size).toBeGreaterThan(5);
    expect(graph.files.size).toBeLessThan(400);
  });

  it("reaches the marketing chrome it is supposed to police", () => {
    expect(graph.files).toContain(join("app", "components", "public-navigation", "public-navbar.tsx"));
  });

  it.each(FORBIDDEN)("keeps $id out of the browser bundle on marketing pages", ({ id, reason }) => {
    const chain = reachedBy(graph, id);
    expect(chain, chain === null ? "" : `${id} reaches the browser via:\n  ${chain.join("\n  -> ")}\n${reason}`).toBe(
      null,
    );
  });
});
