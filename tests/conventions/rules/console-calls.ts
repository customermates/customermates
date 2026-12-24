import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { lineOf } from "./finding";

export type ConsoleCall = { method: string; line: number };

const GLOBAL_OBJECTS = new Set(["global", "globalThis", "self", "window"]);

type Access = ts.PropertyAccessExpression | ts.ElementAccessExpression;

const isAccess = (node: ts.Node): node is Access =>
  ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

function unwrap(expression: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isNonNullExpression(expression)
  )
    return unwrap(expression.expression);
  return expression;
}

function nameOf(access: Access): string {
  if (ts.isPropertyAccessExpression(access)) return access.name.text;
  return ts.isStringLiteralLike(access.argumentExpression) ? access.argumentExpression.text : "<dynamic>";
}

function isConsole(expression: ts.Expression): boolean {
  const target = unwrap(expression);
  if (ts.isIdentifier(target)) return target.text === "console";
  if (!isAccess(target) || nameOf(target) !== "console") return false;

  const owner = unwrap(target.expression);
  return ts.isIdentifier(owner) && GLOBAL_OBJECTS.has(owner.text);
}

export function consoleCalls(file: string, text = readSourceText(file)): ConsoleCall[] {
  if (!text.includes("console") && !text.includes("\\")) return [];

  const source = parseSource(file, text);
  const calls: ConsoleCall[] = [];
  const visit = (node: ts.Node) => {
    if (isAccess(node) && isConsole(node.expression)) calls.push({ method: nameOf(node), line: lineOf(source, node) });
    ts.forEachChild(node, visit);
  };

  visit(source);
  return calls;
}
