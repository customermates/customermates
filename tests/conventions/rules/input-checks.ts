import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import type { Finding } from "./finding";
import { decoratorNames } from "./interactor-contract";

export type InputCheck = "noInput" | "returned" | "missing" | "thrown";

const FROM_BEST_TO_WORST: readonly InputCheck[] = ["noInput", "returned", "missing", "thrown"];
const CALLED_GETTER = /\b(get\w+)\(/g;

const worst = (checks: readonly InputCheck[]) =>
  checks.reduce((left, right) => (FROM_BEST_TO_WORST.indexOf(right) > FROM_BEST_TO_WORST.indexOf(left) ? right : left));

function inputCheckOf(node: ts.ClassDeclaration): InputCheck {
  const methods = node.members.filter(ts.isMethodDeclaration);
  const decorators = methods.flatMap(decoratorNames);
  if (decorators.includes("Enforce")) return "thrown";
  if (decorators.includes("Validate") || decorators.includes("Write")) return "returned";
  const takesInput = methods.some((method) => method.name.getText() === "invoke" && method.parameters.length > 0);
  return takesInput ? "missing" : "noInput";
}

export function interactorInputChecks(file: string, text = readSourceText(file)): Map<string, InputCheck> {
  const classes = parseSource(file, text).statements.filter(ts.isClassDeclaration);
  return new Map(classes.flatMap((node) => (node.name ? [[node.name.text, inputCheckOf(node)]] : [])));
}

function classesMadeIn(node: ts.Node): string[] {
  const names: string[] = [];
  const visit = (part: ts.Node) => {
    if (ts.isNewExpression(part) && ts.isIdentifier(part.expression)) names.push(part.expression.text);
    ts.forEachChild(part, visit);
  };
  visit(node);
  return names;
}

const isExported = (statement: ts.Statement) =>
  ts.canHaveModifiers(statement) &&
  Boolean(ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword));

export function containerGetters(file: string, text = readSourceText(file)): Map<string, string[]> {
  const getters = new Map<string, string[]>();
  for (const statement of parseSource(file, text).statements.filter(isExported)) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
      getters.set(statement.name.text, classesMadeIn(statement.body));
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && initializer && ts.isFunctionLike(initializer))
          getters.set(name.text, classesMadeIn(initializer));
  }
  return getters;
}

export function inputChecksByGetter(
  containers: readonly string[],
  interactors: readonly string[],
): Map<string, InputCheck> {
  const checks = new Map(interactors.flatMap((file) => [...interactorInputChecks(file)]));
  return new Map(
    containers
      .flatMap((file) => [...containerGetters(file)])
      .flatMap(([getter, classes]) => {
        const known = classes.flatMap((name) => checks.get(name) ?? []);
        return known.length > 0 ? [[getter, worst(known)] as const] : [];
      }),
  );
}

export const calledGetters = (file: string, text = readSourceText(file)): string[] => [
  ...new Set([...text.matchAll(CALLED_GETTER)].map(([, getter]) => getter)),
];

export function inputCheckFindings(
  file: string,
  checks: ReadonlyMap<string, InputCheck>,
  { refuseMissing = false }: { refuseMissing?: boolean } = {},
  text = readSourceText(file),
): Finding[] {
  return calledGetters(file, text).flatMap((getter) => {
    const check = checks.get(getter);
    if (check === "thrown")
      return [
        { place: file, problem: `${file} calls ${getter}, whose interactor throws on a wrong input, use @Validate` },
      ];
    if (check === "missing" && refuseMissing)
      return [{ place: file, problem: `${file} calls ${getter}, whose interactor does not check its input` }];
    return [];
  });
}
