import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, walkFiles } from "./walk";

const INTERACTOR_ROOTS = ["core", "features", "ee"];
const EXPORTED_CLASS = /export class (\w+)/g;
const GETTER_CALL = /\b(get\w+)\(/g;
const REQUEST_ROOTS = [join("app", "api"), join("features", "mcp-tools")];

function interactorClassFiles(): Map<string, string> {
  const classes = new Map<string, string>();
  for (const root of INTERACTOR_ROOTS) {
    for (const path of walkFiles(
      join(REPO_ROOT, root),
      (file) => file.endsWith(".interactor.ts") && !file.includes("/__tests__/"),
    )) {
      for (const [, className] of readFileSync(path, "utf8").matchAll(EXPORTED_CLASS)) classes.set(className, path);
    }
  }
  return classes;
}

function constructedClasses(node: ts.Node): string[] {
  const names: string[] = [];
  const visit = (child: ts.Node) => {
    if (ts.isNewExpression(child) && ts.isIdentifier(child.expression)) names.push(child.expression.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

function isExported(statement: ts.Statement) {
  return ts.canHaveModifiers(statement)
    ? (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    : false;
}

function diGetters(source: string): Map<string, string[]> {
  const file = ts.createSourceFile("core/di.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const getters = new Map<string, string[]>();
  for (const statement of file.statements) {
    if (!isExported(statement)) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
      getters.set(statement.name.text, constructedClasses(statement.body));
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name) && declaration.initializer && ts.isFunctionLike(declaration.initializer))
          getters.set(declaration.name.text, constructedClasses(declaration.initializer));
  }
  return getters;
}

function enforcingGetters(): Set<string> {
  const classes = interactorClassFiles();
  const getters = new Set<string>();
  for (const [getter, classNames] of diGetters(readFileSync(join(REPO_ROOT, "core", "di.ts"), "utf8"))) {
    const enforcing = classNames.some((className) => {
      const file = classes.get(className);
      return file !== undefined && readFileSync(file, "utf8").includes("@Enforce(");
    });
    if (enforcing) getters.add(getter);
  }
  return getters;
}

function requestEntryPoints(): string[] {
  return REQUEST_ROOTS.flatMap((root) =>
    walkFiles(
      join(REPO_ROOT, root),
      (path) => /\.tsx?$/.test(path) && !path.includes("/__tests__/") && !/\.test\.tsx?$/.test(path),
    ),
  );
}

describe("request interactor validation", () => {
  it("validates caller input with @Validate, so a malformed value is a failure result rather than a thrown ZodError", () => {
    const enforcing = enforcingGetters();
    const violations = requestEntryPoints().flatMap((path) =>
      [...new Set([...readFileSync(path, "utf8").matchAll(GETTER_CALL)].map(([, getter]) => getter))]
        .filter((getter) => enforcing.has(getter))
        .map((getter) => `${relative(REPO_ROOT, path)} calls ${getter}, whose interactor validates with @Enforce`),
    );

    expect(violations).toEqual([]);
  });

  it("resolves @Enforce interactors through the container so the check cannot pass vacuously", () => {
    expect(enforcingGetters().size).toBeGreaterThan(0);
    expect(requestEntryPoints().length).toBeGreaterThan(0);
  });

  it("reads getters with parameters and block bodies from the container", () => {
    const getters = diGetters(`
      export const getA = () => new AInteractor(getRepo());
      export const getB = (admission: Admission = new Group([])) => new BInteractor(admission);
      export const getC = () => { return new CInteractor(); };
      export function getD() { return new DInteractor(); }
      const getHidden = () => new HiddenInteractor();
    `);

    expect(Object.fromEntries(getters)).toEqual({
      getA: ["AInteractor"],
      getB: ["Group", "BInteractor"],
      getC: ["CInteractor"],
      getD: ["DInteractor"],
    });
  });
});
