import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, walkFiles } from "./walk";

const INTERACTOR_ROOTS = ["core", "features", "ee"];
const EXPORTED_CLASS = /export class (\w+)/g;
const GETTER_CALL = /\b(get\w+)\(/g;
const REQUEST_ROOTS = [join("app", "api"), join("features", "mcp-tools")];
const INVOKE_WITH_INPUT = /async invoke\(\s*[^)\s]/;

type Validation = "validate" | "enforce" | "none" | "noInput";

const VALIDATION_SEVERITY: Readonly<Record<Validation, number>> = { noInput: 0, validate: 1, none: 2, enforce: 3 };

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

function validation(source: string): Validation {
  if (source.includes("@Enforce(")) return "enforce";
  if (source.includes("@Validate(") || source.includes("@Write(")) return "validate";
  return INVOKE_WITH_INPUT.test(source) ? "none" : "noInput";
}

function gettersByValidation(): Map<string, Validation> {
  const classes = interactorClassFiles();
  const getters = new Map<string, Validation>();
  for (const [getter, classNames] of diGetters(readFileSync(join(REPO_ROOT, "core", "di.ts"), "utf8"))) {
    const validations = classNames.flatMap((className) => {
      const file = classes.get(className);
      return file === undefined ? [] : [validation(readFileSync(file, "utf8"))];
    });
    if (validations.length === 0) continue;
    getters.set(
      getter,
      validations.reduce((worst, next) => (VALIDATION_SEVERITY[next] > VALIDATION_SEVERITY[worst] ? next : worst)),
    );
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

function calledGetters(path: string): string[] {
  return [...new Set([...readFileSync(path, "utf8").matchAll(GETTER_CALL)].map(([, getter]) => getter))];
}

describe("request interactor validation", () => {
  it("never validates request input with @Enforce, and an MCP tool's interactor with input carries @Validate or @Write", () => {
    const getters = gettersByValidation();
    const violations = requestEntryPoints().flatMap((path) =>
      calledGetters(path).flatMap((getter) => {
        const entry = getters.get(getter);
        if (!entry || entry === "validate" || entry === "noInput") return [];
        if (entry === "none" && !path.endsWith(".mcp-tools.ts")) return [];
        return [
          `${relative(REPO_ROOT, path)} calls ${getter}, whose interactor ${entry === "enforce" ? "validates with @Enforce" : "has neither @Validate nor @Write"}`,
        ];
      }),
    );

    expect(violations).toEqual([]);
  });

  it("resolves interactors through the container so the check cannot pass vacuously", () => {
    const getters = gettersByValidation();
    expect([...getters.values()].filter((entry) => entry === "enforce").length).toBeGreaterThan(0);
    expect(requestEntryPoints().length).toBeGreaterThan(0);
  });

  it("resolves every interactor getter an MCP tool calls to an interactor class", () => {
    const getters = gettersByValidation();
    const called = requestEntryPoints()
      .filter((path) => path.endsWith(".mcp-tools.ts"))
      .flatMap((path) => calledGetters(path).filter((getter) => getter.endsWith("Interactor")));
    expect(called.length).toBeGreaterThan(0);
    expect([...new Set(called)].filter((getter) => !getters.has(getter)).sort()).toEqual([]);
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
