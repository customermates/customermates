import { describe, expect, it } from "vitest";

import { reachedBy, serverGraph } from "./client-graph";
import { fixtureGraph, isModuleSource, referencesTo, repositoryGraph, runtimeTargets } from "./module-graph";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, hasDirective, isTestPath, readSourceText, repoFiles } from "./walk";

const PRISMA_REPOSITORY = /prisma-[^"']*\.repository/;
const REPOSITORY_GETTER_CALL = /\bget\w+Repo\(/;
const STEP_DIRECTORIES = ["workflows", "app/api/cron"];

const STEP_REPOSITORY_ALLOWLIST = new Map([
  ["workflows/agent-turn.ts", "the agent turn steps persist the turn through the agent chat repository directly"],
  ["workflows/reconcile-routine-runs.ts", "the lease normalization step calls the agent chat repository directly"],
]);
const DI_FILE = "core/di.ts";
const OPENAPI_SPEC_FILE = "core/openapi/openapi-spec.ts";

function sourceFilesUnder(directories: readonly string[]): string[] {
  return repoFiles(directories, /\.tsx?$/).filter((file) => !isTestPath(file));
}

function repositoryImports(files: readonly string[], graph = repositoryGraph()): string[] {
  return referencesTo(PRISMA_REPOSITORY, files, graph)
    .filter(({ file, typeOnly }) => file !== DI_FILE && !typeOnly)
    .map(({ file, line, specifier }) => `${file}:${line} value-imports "${specifier}" outside ${DI_FILE}`);
}

function unregistered(pattern: RegExp, registryFile: string): string[] {
  const registered = new Set(runtimeTargets(repositoryGraph(), registryFile));
  return sourceFilesUnder(["features", "ee"])
    .filter((file) => pattern.test(file) && !registered.has(file))
    .map((file) => `${file} is not imported by ${registryFile}`);
}

describe("dependency injection boundaries", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("only core/di.ts value-imports prisma-*.repository files", () => {
    const violations = repositoryImports(sourceFilesUnder([...UI_DIRECTORIES, "core", "workflows"]));

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("reports a repository that a file imports with itself or later, and lets a type and the container pass", () => {
    const files = {
      [DI_FILE]: 'import { PrismaTaskRepo } from "@/features/tasks/prisma-task.repository";\n',
      "app/later.ts": 'const { PrismaTaskRepo } = await import("@/features/tasks/prisma-task.repository");\n',
      "app/page.ts": '\nimport { PrismaTaskRepo } from "@/features/tasks/prisma-task.repository";\n',
      "app/type.ts": 'import { type PrismaTaskRepo } from "@/features/tasks/prisma-task.repository";\n',
    };

    expect(repositoryImports(Object.keys(files), fixtureGraph(files))).toEqual([
      'app/later.ts:1 value-imports "@/features/tasks/prisma-task.repository" outside core/di.ts',
      'app/page.ts:2 value-imports "@/features/tasks/prisma-task.repository" outside core/di.ts',
    ]);
  });

  it("every interactor is registered in core/di.ts", () => {
    const violations = unregistered(/\.interactor\.ts$/, DI_FILE);

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("every openapi operation file is registered in the openapi spec", () => {
    const violations = unregistered(/\.openapi\.ts$/, OPENAPI_SPEC_FILE);

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("lets workflow steps and cron routes reach repositories only through system interactors", () => {
    const callers = sourceFilesUnder(STEP_DIRECTORIES).filter((file) =>
      REPOSITORY_GETTER_CALL.test(readSourceText(file)),
    );
    const violations = callers
      .filter((file) => !STEP_REPOSITORY_ALLOWLIST.has(file))
      .map((file) => `${file} calls a repository getter; enter through a @SystemInteractor instead`);
    const stale = [...STEP_REPOSITORY_ALLOWLIST.keys()].filter((file) => !callers.includes(file));

    expect(violations, violations.join("\n")).toEqual([]);
    expect(stale, "The allowlist only shrinks: remove files that no longer call a repository getter").toEqual([]);
  });

  describe("the container", () => {
    const container = serverGraph([DI_FILE]);

    it("loads nothing that needs a page request, because workflow steps load it outside one", () => {
      const actionResult = serverGraph(["core/utils/action-result.ts"]);

      expect(reachedBy(actionResult, "next/navigation")).toEqual(["core/utils/action-result.ts", "next/navigation"]);
      expect(container.files.size).toBeGreaterThan(1000);
      expect(reachedBy(container, "next/navigation"), "return the redirect as an outcome instead").toBeNull();
    });

    it("loads no client component, because every page that asks the container would ship it", () => {
      const chains = [...container.files]
        .filter((file) => isModuleSource(file) && hasDirective(file, "use client"))
        .map((file) => container.chainTo(file).join("\n  -> "));

      expect(chains, chains.join("\n")).toEqual([]);
    });
  });

  it("sees the expected wiring surface", () => {
    const container = runtimeTargets(repositoryGraph(), DI_FILE);
    const spec = runtimeTargets(repositoryGraph(), OPENAPI_SPEC_FILE);

    expect(container.filter((file) => file.endsWith(".interactor.ts")).length).toBeGreaterThan(100);
    expect(container.filter((file) => PRISMA_REPOSITORY.test(file)).length).toBeGreaterThan(10);
    expect(spec.filter((file) => file.endsWith(".openapi.ts")).length).toBeGreaterThan(20);
    expect(spec).toContain("features/records/records.openapi.ts");
  });
});
