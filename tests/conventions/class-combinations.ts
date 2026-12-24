import ts from "typescript";

import { repositoryGraph } from "./module-graph";
import { parseSource } from "./walk";

export type ClassCombination = { place: string; classNames: string; element: ts.JsxOpeningLikeElement | null };

type Keep = (className: string) => boolean;

const JOINS_CLASSES = new Set(["cn", "cva", "clsx"]);
const CLASS_ATTRIBUTE = /^(?:c|\w+C)lassName$/;
const NO_CHOICE = /^(?:compoundVariants|defaultVariants)$/;
const NOTHING = [""];

const unique = (texts: string[]) => [...new Set(texts)];

function joined(lists: string[][]): string[] {
  return lists.reduce(
    (texts, next) => unique(texts.flatMap((text) => next.map((part) => `${text} ${part}`.trim()))),
    NOTHING,
  );
}

function choices(node: ts.ObjectLiteralExpression, inside: (child: ts.Node) => string[]): string[] {
  const values = node.properties
    .filter(ts.isPropertyAssignment)
    .filter((entry) => !NO_CHOICE.test(entry.name.getText()))
    .map((entry) => entry.initializer);
  const groups = values.some(ts.isObjectLiteralExpression);
  return groups ? joined(values.map(inside)) : unique([...NOTHING, ...values.flatMap(inside)]);
}

function results(body: ts.Node): ts.Expression[] {
  if (ts.isExpression(body)) return [body];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

/** What a name at the top of a file stands for, also where the file imports it: a value, or all results of a function. */
function meanings(name: string, source: ts.SourceFile): ts.Expression[] {
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      return statement.body ? results(statement.body) : [];
    if (ts.isVariableStatement(statement)) {
      const value = statement.declarationList.declarations.find((entry) => entry.name.getText() === name)?.initializer;
      if (value) return ts.isArrowFunction(value) ? results(value.body) : [value];
    }
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const names = statement.importClause?.namedBindings;
      const entry = names && ts.isNamedImports(names) && names.elements.find((element) => element.name.text === name);
      if (!entry) continue;
      const file = repositoryGraph().resolve(source.fileName, statement.moduleSpecifier.text);
      return file ? meanings((entry.propertyName ?? entry.name).text, parseSource(file)) : [];
    }
  }
  return [];
}

/** Every text an expression can turn into: both sides of a condition, one variant of each kind. */
export function possibleTexts(node: ts.Node, keep: Keep = () => true): string[] {
  const inside = (child: ts.Node) => possibleTexts(child, keep);
  const kept = (text: string) => text.split(/\s+/).filter(Boolean).filter(keep).join(" ");
  const named = (name: ts.Expression) => {
    const texts = ts.isIdentifier(name) ? meanings(name.text, name.getSourceFile()).flatMap(inside) : [];
    return texts.length > 0 ? unique(texts) : NOTHING;
  };

  if (ts.isStringLiteralLike(node)) return [kept(node.text)];
  if (ts.isTemplateExpression(node)) {
    const spans = node.templateSpans.flatMap((span) => [inside(span.expression), [kept(span.literal.text)]]);
    return joined([[kept(node.head.text)], ...spans]);
  }
  if (ts.isConditionalExpression(node)) return unique([...inside(node.whenTrue), ...inside(node.whenFalse)]);
  if (ts.isBinaryExpression(node)) {
    const optional = node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
    return unique([...(optional ? NOTHING : inside(node.left)), ...inside(node.right)]);
  }
  if (ts.isCallExpression(node))
    return JOINS_CLASSES.has(node.expression.getText()) ? joined(node.arguments.map(inside)) : named(node.expression);
  if (ts.isIdentifier(node)) return named(node);
  if (ts.isElementAccessExpression(node)) return named(node.expression);
  if (ts.isArrayLiteralExpression(node)) return joined(node.elements.map(inside));
  if (ts.isObjectLiteralExpression(node)) return choices(node, inside);
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node) || ts.isAsExpression(node))
    return node.expression ? inside(node.expression) : NOTHING;
  return NOTHING;
}

/** Every combination of class names a file can put on one element. What only its caller knows is not in it. */
export function classCombinations(file: string, keep: Keep, text?: string): ClassCombination[] {
  const source = parseSource(file, text);
  const found: ClassCombination[] = [];
  const add = (node: ts.Node, element: ts.JsxOpeningLikeElement | null) => {
    const place = `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
    for (const classNames of possibleTexts(node, keep)) if (classNames) found.push({ place, classNames, element });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && node.initializer && CLASS_ATTRIBUTE.test(node.name.getText(source)))
      add(node.initializer, node.parent.parent);
    else if (
      ts.isStringLiteralLike(node) ||
      (ts.isCallExpression(node) && JOINS_CLASSES.has(node.expression.getText()))
    )
      add(node, null);
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
