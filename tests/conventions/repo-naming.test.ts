import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import { orThrowNameFindings } from "./rules/or-throw-names";
import { REPO_ROOT, parseSource, repoFiles, walkFiles } from "./walk";

const BYPASS_DECORATOR = "BypassTenantGuard";
const SCOPE_SUFFIX = /Unscoped|CompanyWide/;

type RepoMethod = { file: string; line: number; name: string; hasBypassDecorator: boolean };

const repositories = repoFiles(["features", "ee", "core"], /(\.repo|[.-]repository)\.ts$/);

function hasBypassDecorator(node: ts.MethodDeclaration) {
  return (node.modifiers ?? []).some(
    (modifier) =>
      ts.isDecorator(modifier) && ts.isIdentifier(modifier.expression) && modifier.expression.text === BYPASS_DECORATOR,
  );
}

function collectRepoMethods() {
  const methods: RepoMethod[] = [];
  for (const file of repositories) {
    const source = parseSource(file);
    const visit = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && node.body && ts.isIdentifier(node.name)) {
        methods.push({
          file,
          line: ts.getLineAndCharacterOfPosition(source, node.name.getStart(source)).line + 1,
          name: node.name.text,
          hasBypassDecorator: hasBypassDecorator(node),
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return methods;
}

const methods = collectRepoMethods();

function bypassOutsideRepositories() {
  const violations: string[] = [];
  for (const path of ["app", "features", "ee", "core", "workflows"].flatMap((dir) =>
    walkFiles(
      join(REPO_ROOT, dir),
      (candidate) => /\.tsx?$/.test(candidate) && !/(__tests__|\.test\.tsx?$)/.test(candidate),
    ),
  )) {
    if (/(\.repository\.ts|-repository\.ts)$/.test(path)) continue;
    const text = readFileSync(path, "utf8");
    if (!text.includes(`@${BYPASS_DECORATOR}`)) continue;
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && hasBypassDecorator(node))
        violations.push(
          `${relative(REPO_ROOT, path)}:${ts.getLineAndCharacterOfPosition(source, node.getStart(source)).line + 1} ${node.name.getText(source)}`,
        );
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return violations;
}

describe("repository naming conventions", () => {
  it(
    "every method named *Unscoped* carries @BypassTenantGuard",
    () => {
      const violations = methods
        .filter((method) => /Unscoped/.test(method.name) && !method.hasBypassDecorator)
        .map((method) => `${method.file}:${method.line} ${method.name} is named Unscoped but lacks @BypassTenantGuard`);

      expect(violations, violations.join("\n")).toEqual([]);
    },
  );

  it(
    "every @BypassTenantGuard method is named *Unscoped* or *CompanyWide*",
    () => {
      const violations = methods
        .filter((method) => method.hasBypassDecorator && !SCOPE_SUFFIX.test(method.name))
        .map(
          (method) =>
            `${method.file}:${method.line} ${method.name} carries @BypassTenantGuard without Unscoped/CompanyWide name`,
        );

      expect(violations, violations.join("\n")).toEqual([]);
    },
  );

  it("says OrThrow in the name of a method that throws on a missing row, and only there", () => {
    expect(problemsOf(repositories.flatMap((file) => orThrowNameFindings(file)))).toEqual([]);
  });

  it(
    "@BypassTenantGuard is used only inside *.repository.ts files",
    () => {
      const violations = bypassOutsideRepositories();

      expect(violations, violations.join("\n")).toEqual([]);
    },
  );

  it("sees the expected repository surface", () => {
    expect(methods.length).toBeGreaterThan(100);
    expect(methods.some((method) => method.hasBypassDecorator)).toBe(true);
    expect(methods.some((method) => method.name.endsWith("OrThrow"))).toBe(true);
  });
});
