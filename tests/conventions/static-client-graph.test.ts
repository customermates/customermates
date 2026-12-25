import { describe, expect, it } from "vitest";

import { type ImportGraph, clientGraph, reachedBy, routeFiles, routeSources } from "./client-graph";
import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { hasDirective, isTestPath, repoFiles } from "./walk";

// Every module reachable from a "use client" file is bundled into the browser, so one value import
// of a server-shaped module puts that module's whole dependency tree on a marketing page. Three
// landed that way at once: theme-switcher.tsx imported the Prisma `Theme` enum as a value and
// shipped the generated client plus the full database model-name table (70 KB) to every blog post;
// public-navbar.tsx wrapped itself in mobx-react-lite's observer() while reading no observable; and
// the marketing shell statically imported the docs sidebar so every non-docs page paid for it.
// None of them is visible in a diff, and all three survived a green suite.
const FORBIDDEN_ON_PUBLIC_PAGES = [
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
    id: "zod",
    reason:
      "schemas validate on the server; a browser check reuses the literals in ad-attribution.constants.ts instead of shipping Zod and its locale packs",
  },
];

const FORBIDDEN_IN_EVERY_BROWSER_FILE = [
  { id: "core/di.ts", reason: "the container builds every repository; call a server action instead" },
  { id: "prisma/db.ts", reason: "only the server talks to the database" },
  { id: "@prisma", reason: "only the server talks to the database" },
  { id: "pg", reason: "only the server talks to the database" },
  { id: "server-only", reason: "the module says itself that it stays on the server" },
  {
    id: "core/observability/server.ts",
    reason: "server error reporting depends on the Workflow runtime and must stay out of the browser graph",
  },
];

function expectWithout(graph: ImportGraph, { id, reason }: { id: string; reason: string }) {
  const chain = reachedBy(graph, id);
  expect(chain, chain === null ? "" : `${id} reaches the browser via:\n  ${chain.join("\n  -> ")}\n${reason}`).toBe(
    null,
  );
}

describe("browser files that a public page loads with itself", () => {
  const graph = clientGraph([
    ...routeSources("app", { deep: false }),
    ...routeSources("app/[locale]", { deep: false }),
    ...routeFiles("app/[locale]/(static)"),
  ]);

  it("are neither none nor the whole repository, and the navigation is among them", () => {
    expect(graph.files.size).toBeGreaterThan(5);
    expect(graph.files.size).toBeLessThan(400);
    expect(graph.files).toContain("app/components/public-navigation/public-navbar.tsx");
  });

  it.each(FORBIDDEN_ON_PUBLIC_PAGES)("leave out $id", (rule) => expectWithout(graph, rule));
});

describe("browser files of the whole app, those loaded later included", () => {
  const clientFiles = repoFiles(APPLICATION_DIRECTORIES, /\.tsx?$/).filter(
    (file) => !isTestPath(file) && hasDirective(file, "use client"),
  );
  const graph = clientGraph(clientFiles, { followLazy: true });

  it("are more than the files that say so themselves", () => {
    expect(clientFiles.length).toBeGreaterThan(500);
    expect(graph.files.size).toBeGreaterThan(clientFiles.length);
  });

  it.each(FORBIDDEN_IN_EVERY_BROWSER_FILE)("leave out $id", (rule) => expectWithout(graph, rule));
});
