import { existsSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, parseSource, readSourceText, walkFiles } from "./walk";

const RECORD_ENGINE = "features/records";
const RECORD_HISTORY = "features/activities";
const RECORD_HISTORY_FILES = [
  "activities.schema.ts",
  "activity-kinds.ts",
  "activity-record-refs.ts",
  "configuration-activity.ts",
  "get-record-activities.interactor.ts",
  "get-record-activity-presentation.interactor.ts",
  "get-trashed-record-activities.interactor.ts",
  "link-changes.ts",
  "prisma-record-activities.repository.ts",
  "record-activities.repo.ts",
  "record-activities.schema.ts",
  "record-activity-query.ts",
  "record-activity-sources.ts",
  "record-activity-view.ts",
  "system-actor-process.ts",
  "system-audit-events.ts",
];
const COMPOSITION_ROOT = "core/di.ts";
const RESPONSE_SCHEMA_EDGES = new Set([
  "features/activities/activities.schema.ts -> ee/messaging/activities/messaging-activity.schema.ts",
]);
const SOURCE_EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

const toRepoPath = (path: string) => relative(REPO_ROOT, path).split(sep).join("/");
const isTestFile = (file: string) => file.split("/").includes("__tests__") || /\.test\.tsx?$/.test(file);
const isEnterprise = (file: string) => file.startsWith("ee/");

function sourceFiles(root: string): string[] {
  return walkFiles(join(REPO_ROOT, root), (path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
    .map(toRepoPath)
    .filter((file) => !isTestFile(file))
    .sort();
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
  return clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((element) => element.isTypeOnly);
}

function runtimeSpecifiers(file: string): string[] {
  const source = parseSource(file, readSourceText(join(REPO_ROOT, file)));
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      if (!isTypeOnlyImport(node)) found.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      found.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      found.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function resolveSource(file: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(REPO_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(REPO_ROOT, dirname(file), specifier)
      : undefined;
  if (!base) return undefined;
  for (const extension of SOURCE_EXTENSIONS) {
    const candidate = `${base}${extension}`;
    if (/\.tsx?$/.test(candidate) && existsSync(candidate) && statSync(candidate).isFile()) return toRepoPath(candidate);
  }
  return undefined;
}

function enterpriseChain(start: string, clean: Set<string>): string[] | null {
  const parents = new Map<string, string>();
  const queue = [start];
  const seen = new Set(queue);
  while (queue.length) {
    const file = queue.shift()!;
    if (isEnterprise(file)) {
      const chain = [file];
      for (let step = parents.get(file); step; step = parents.get(step)) chain.unshift(step);
      return chain;
    }
    if (clean.has(file)) continue;
    for (const specifier of runtimeSpecifiers(file)) {
      const target = resolveSource(file, specifier);
      if (!target || target === COMPOSITION_ROOT || seen.has(target)) continue;
      if (RESPONSE_SCHEMA_EDGES.has(`${file} -> ${target}`)) continue;
      seen.add(target);
      parents.set(target, file);
      queue.push(target);
    }
  }
  for (const file of seen) clean.add(file);
  return null;
}

describe("ee licence boundary", () => {
  it(
    "keeps the record engine and record history free of run-time imports from ee/",
    () => {
      const direct = [...sourceFiles(RECORD_ENGINE), ...sourceFiles(RECORD_HISTORY)].flatMap((file) =>
        runtimeSpecifiers(file)
          .map((specifier) => resolveSource(file, specifier))
          .filter((target): target is string => Boolean(target && isEnterprise(target)))
          .map((target) => `${file} -> ${target}`)
          .filter((entry) => !RESPONSE_SCHEMA_EDGES.has(entry)),
      );
      expect(direct, "type-only imports from ee/ are allowed; invert run-time ones through a port").toEqual([]);
      expect(
        [...RESPONSE_SCHEMA_EDGES].filter((entry) => {
          const [file, target] = entry.split(" -> ");
          return !runtimeSpecifiers(file).some((specifier) => resolveSource(file, specifier) === target);
        }),
        "remove response schema edges that no longer exist",
      ).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "keeps the record engine runnable without ee/ through everything it imports at run time",
    () => {
      const clean = new Set<string>();
      const chains = [...sourceFiles(RECORD_ENGINE), ...sourceFiles(RECORD_HISTORY)]
        .flatMap((file) => {
          const chain = enterpriseChain(file, clean);
          return chain ? [chain.join(" -> ")] : [];
        });
      expect(chains).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("keeps record history in open core, outside ee/", () => {
    const missing = RECORD_HISTORY_FILES.filter((name) => !existsSync(join(REPO_ROOT, RECORD_HISTORY, name)));
    expect(missing).toEqual([]);
    const history = new Set(RECORD_HISTORY_FILES);
    const inEnterprise = sourceFiles("ee").filter((file) => history.has(basename(file)));
    expect(inEnterprise).toEqual([]);
  });
});
