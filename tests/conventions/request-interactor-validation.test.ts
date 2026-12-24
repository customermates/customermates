import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import { calledGetters, inputCheckFindings, inputChecksByGetter } from "./rules/input-checks";
import { hasDirective, isTestPath, repoFiles } from "./walk";

const production = (directories: string[], pattern: RegExp) =>
  repoFiles(directories, pattern).filter((file) => !isTestPath(file));

const checks = inputChecksByGetter(["core/di.ts"], production(["core", "features", "ee"], /\.interactor\.ts$/));
const routesAndTools = production(["app/api", "features/mcp-tools"], /\.tsx?$/);
const serverActions = production(["app", "components", "ee", "features"], /\.tsx?$/).filter((file) =>
  hasDirective(file, "use server"),
);
const entryPoints = [...routesAndTools, ...serverActions];
const isMcpTool = (file: string) => file.endsWith(".mcp-tools.ts");

describe("request interactor validation", () => {
  it("never checks what a route, a tool or a server action hands in with @Enforce, and an MCP tool's interactor with input carries @Validate or @Write", () => {
    expect(
      problemsOf(entryPoints.flatMap((file) => inputCheckFindings(file, checks, { refuseMissing: isMcpTool(file) }))),
    ).toEqual([]);
  });

  it("resolves interactors through the container so the check cannot pass vacuously", () => {
    expect([...checks.values()]).toContain("thrown");
    expect(routesAndTools.length).toBeGreaterThan(0);
    expect(serverActions.length).toBeGreaterThan(0);
  });

  it("resolves every interactor getter an MCP tool calls to an interactor class", () => {
    const called = entryPoints
      .filter(isMcpTool)
      .flatMap((file) => calledGetters(file).filter((getter) => getter.endsWith("Interactor")));
    expect(called.length).toBeGreaterThan(0);
    expect([...new Set(called)].filter((getter) => !checks.has(getter)).sort()).toEqual([]);
  });
});
