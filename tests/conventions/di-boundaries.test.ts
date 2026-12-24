import { readFileSync } from "node:fs";
import { join,relative } from "node:path";

import ts from "typescript";
import { describe,expect,it } from "vitest";

import { reachedBy,serverGraph } from "./client-graph";
import { REPO_ROOT,walkFiles } from "./walk";

const PRISMA_REPOSITORY_SPECIFIER = /prisma-[^"']*\.repository/;
const REPOSITORY_GETTER_CALL = /\bget\w+Repo\(/;
const STEP_DIRECTORIES = ["workflows", "app/api/cron"];

const STEP_REPOSITORY_ALLOWLIST = new Map([
  ["workflows/agent-turn.ts", "the agent turn steps persist the turn through the agent chat repository directly"],
  ["workflows/reconcile-routine-runs.ts", "the lease normalization step calls the agent chat repository directly"],
]);
const DI_FILE = "core/di.ts";
const OPENAPI_SPEC_FILE = "core/openapi/openapi-spec.ts";

function isTestPath(path: string) {
  return path.includes("__tests__") || path.startsWith("tests/");
}

function sourceFilesUnder(dirs: string[]) {
  return dirs.flatMap((dir) => walkFiles(join(REPO_ROOT, dir), (path) => /\.(ts|tsx)$/.test(path)));
}

function parse(path: string, text: string) {
  const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

function isTypeOnlyImport(statement: ts.ImportDeclaration) {
  const clause = statement.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  if (!clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;

  return clause.namedBindings.elements.every((element) => element.isTypeOnly);
}

function importSpecifiers(path: string) {
  const source = parse(path, readFileSync(path, "utf8"));
  const specifiers: { specifier: string; typeOnly: boolean; line: number }[] = [];
  for (const statement of source.statements) {
    const isImport = ts.isImportDeclaration(statement);
    const isExport = ts.isExportDeclaration(statement);
    if (!isImport && !isExport) continue;
    const moduleSpecifier = statement.moduleSpecifier;
    if (!moduleSpecifier || !ts.isStringLiteral(moduleSpecifier)) continue;
    specifiers.push({
      specifier: moduleSpecifier.text,
      typeOnly: isImport ? isTypeOnlyImport(statement) : statement.isTypeOnly,
      line: ts.getLineAndCharacterOfPosition(source, moduleSpecifier.getStart(source)).line + 1,
    });
  }
  return specifiers;
}

function specifiersImportedBy(registryFile: string) {
  return new Set(importSpecifiers(join(REPO_ROOT, registryFile)).map((entry) => entry.specifier));
}

function unregistered(pattern: RegExp, registryFile: string) {
  const registered = specifiersImportedBy(registryFile);

  return sourceFilesUnder(["features", "ee"])
    .map((path) => relative(REPO_ROOT, path))
    .filter((file) => pattern.test(file) && !isTestPath(file))
    .filter((file) => !registered.has(`@/${file.replace(/\.ts$/, "")}`))
    .map((file) => `${file} is not imported by ${registryFile}`);
}

describe("dependency injection boundaries", () => {
  it(
    "only core/di.ts value-imports prisma-*.repository files",
    () => {
      const violations: string[] = [];
      for (const path of sourceFilesUnder(["app", "components", "features", "ee", "core", "workflows"])) {
        const file = relative(REPO_ROOT, path);
        if (file === DI_FILE || isTestPath(file)) continue;
        const text = readFileSync(path, "utf8");
        if (!PRISMA_REPOSITORY_SPECIFIER.test(text)) continue;
        for (const entry of importSpecifiers(path)) {
          if (!PRISMA_REPOSITORY_SPECIFIER.test(entry.specifier)) continue;
          if (entry.typeOnly) continue;
          violations.push(`${file}:${entry.line} value-imports "${entry.specifier}" outside ${DI_FILE}`);
        }
      }

      expect(violations, violations.join("\n")).toEqual([]);
    },
  );

  it("every interactor is registered in core/di.ts", () => {
    const violations = unregistered(/\.interactor\.ts$/, DI_FILE);

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it(
    "every openapi operation file is registered in the openapi spec",
    () => {
      const violations = unregistered(/\.openapi\.ts$/, OPENAPI_SPEC_FILE);

      expect(violations, violations.join("\n")).toEqual([]);
    },
  );

  it("lets workflow steps and cron routes reach repositories only through system interactors", () => {
    const callers = sourceFilesUnder(STEP_DIRECTORIES)
      .map((path) => ({ file: relative(REPO_ROOT, path), text: readFileSync(path, "utf8") }))
      .filter(({ file, text }) => !isTestPath(file) && REPOSITORY_GETTER_CALL.test(text))
      .map(({ file }) => file);
    const violations = callers
      .filter((file) => !STEP_REPOSITORY_ALLOWLIST.has(file))
      .map((file) => `${file} calls a repository getter; enter through a @SystemInteractor instead`);
    const stale = [...STEP_REPOSITORY_ALLOWLIST.keys()].filter((file) => !callers.includes(file));

    expect(violations, violations.join("\n")).toEqual([]);
    expect(stale, "The allowlist only shrinks: remove files that no longer call a repository getter").toEqual([]);
  });

  it("loads nothing that needs a page request, because workflow steps load the container outside one", () => {
    const container = serverGraph([DI_FILE]);
    const actionResult = serverGraph(["core/utils/action-result.ts"]);

    expect(reachedBy(actionResult, "next/navigation")).toEqual(["core/utils/action-result.ts", "next/navigation"]);
    expect(container.files.size).toBeGreaterThan(1000);
    expect(reachedBy(container, "next/navigation"), "return the redirect as an outcome instead").toBeNull();
  });

  it("sees the expected wiring surface", () => {
    const diImports = specifiersImportedBy(DI_FILE);
    const prismaImports = [...diImports].filter((specifier) => PRISMA_REPOSITORY_SPECIFIER.test(specifier));
    expect([...diImports].filter((specifier) => specifier.endsWith(".interactor")).length).toBeGreaterThan(100);
    expect(prismaImports.length).toBeGreaterThan(10);
    const specImports = specifiersImportedBy(OPENAPI_SPEC_FILE);
    expect([...specImports].filter((specifier) => specifier.endsWith(".openapi")).length).toBeGreaterThan(30);
    expect(specImports.has("@/features/records/records.openapi")).toBe(true);
  });
});
