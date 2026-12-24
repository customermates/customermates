import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { type Finding, lineOf } from "./finding";

const CHANGES_TEXT = /\b(?:replace|replaceAll|split)\(/;
const CONVERSIONS = new Set(["Number", "parseFloat", "parseInt", "Number.parseFloat", "Number.parseInt"]);
const SEPARATOR = /^[.,]$/;
const SEPARATOR_PATTERN = /\\\.(?![a-z])|(?<![\\{\d]),|\[[^\]]*[.,]/i;
const KEPT_GROUP = /\((?!\?)[^()]*\)/g;

type Change = { pattern: ts.Expression; replacement: ts.StringLiteralLike };

function patternOf(given: ts.Expression): ts.Expression {
  if (!ts.isIdentifier(given)) return given;
  const statements = given.getSourceFile().statements.filter(ts.isVariableStatement);
  const constants = statements.flatMap(({ declarationList }) => [...declarationList.declarations]);
  return constants.find(({ name }) => ts.isIdentifier(name) && name.text === given.text)?.initializer ?? given;
}

function changeOf(node: ts.Node): Change | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const method = node.expression.name.text;
  const [pattern] = node.arguments;
  let replacement: ts.Expression | undefined;
  if (method === "replace" || method === "replaceAll") replacement = node.arguments[1];
  else if (method === "split" && ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === "join")
    replacement = ts.isCallExpression(node.parent.parent) ? node.parent.parent.arguments[0] : undefined;
  return replacement && ts.isStringLiteralLike(replacement) ? { pattern: patternOf(pattern), replacement } : undefined;
}

function dropsSeparator({ pattern, replacement }: Change): boolean {
  if (ts.isStringLiteralLike(pattern)) return SEPARATOR.test(pattern.text);
  if (!ts.isRegularExpressionLiteral(pattern)) return false;
  return SEPARATOR_PATTERN.test(replacement.text.includes("$") ? pattern.text.replace(KEPT_GROUP, "") : pattern.text);
}

function changesSeparators(node: ts.Node): boolean {
  const change = changeOf(node);
  if (change && dropsSeparator(change)) return true;
  return ts.forEachChild(node, (child) => changesSeparators(child) || undefined) ?? false;
}

function turnsCommaIntoPoint(node: ts.Node, source: ts.SourceFile): boolean {
  const change = changeOf(node);
  if (!change || change.replacement.text !== ".") return false;
  return dropsSeparator(change) && change.pattern.getText(source).includes(",");
}

function functionsAround(node: ts.Node): ts.Node[] {
  const around: ts.Node[] = [];
  for (let at = node.parent; at; at = at.parent) if (ts.isFunctionLike(at) || ts.isSourceFile(at)) around.push(at);
  return around;
}

function namesWithChangedSeparators(source: ts.SourceFile): Map<ts.Node, Set<string>> {
  const names = new Map<ts.Node, Set<string>>();
  const remember = (node: ts.Node, name: string) => {
    const [nearest] = functionsAround(node);
    names.set(nearest, (names.get(nearest) ?? new Set<string>()).add(name));
  };
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      if (changesSeparators(node.initializer)) remember(node, node.name.text);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      if (ts.isIdentifier(node.left) && changesSeparators(node.right)) remember(node, node.left.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function convertedValue(node: ts.Node, source: ts.SourceFile): ts.Expression | undefined {
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.PlusToken) return node.operand;
  if (ts.isCallExpression(node) && CONVERSIONS.has(node.expression.getText(source))) return node.arguments[0];
  return undefined;
}

export function numberReaders(file: string, text = readSourceText(file)): Finding[] {
  if (!CHANGES_TEXT.test(text)) return [];

  const source = parseSource(file, text);
  const changed = namesWithChangedSeparators(source);
  const isChangedName = (value: ts.Expression) =>
    ts.isIdentifier(value) && functionsAround(value).some((around) => changed.get(around)?.has(value.text));
  const lines = new Set<number>();
  const visit = (node: ts.Node) => {
    const value = convertedValue(node, source);
    if ((value && (changesSeparators(value) || isChangedName(value))) || turnsCommaIntoPoint(node, source))
      lines.add(lineOf(source, node));
    ts.forEachChild(node, visit);
  };

  visit(source);
  return [...lines].map((line) => ({ place: file, problem: `${file}:${line}` }));
}
