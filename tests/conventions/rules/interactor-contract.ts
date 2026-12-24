import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { lineOf, type Finding } from "./finding";

type InteractorClass = ts.ClassDeclaration & { name: ts.Identifier };
type MayBeThrown = (thrown: ts.Expression) => boolean;

export function decoratorNames(node: ts.HasDecorators): string[] {
  return (ts.getDecorators(node) ?? []).flatMap(({ expression }) => {
    const name = ts.isCallExpression(expression) ? expression.expression : expression;
    return ts.isIdentifier(name) ? [name.text] : [];
  });
}

const isAbstract = (node: ts.ClassDeclaration) =>
  Boolean(node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword));

const isInteractorClass = (node: ts.Node): node is InteractorClass =>
  ts.isClassDeclaration(node) && Boolean(node.name?.text.endsWith("Interactor")) && !isAbstract(node);

function classesOf(source: ts.SourceFile): ts.ClassLikeDeclaration[] {
  const found: ts.ClassLikeDeclaration[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isClassLike(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const methodsOf = (node: ts.ClassLikeDeclaration) =>
  node.members.filter((member): member is ts.MethodDeclaration => ts.isMethodDeclaration(member) && !!member.body);

export function interactorEntryFindings(
  file: string,
  entryDecorators: readonly string[],
  text = readSourceText(file),
): Finding[] {
  const source = parseSource(file, text);
  return source.statements.filter(isInteractorClass).flatMap((node) => {
    const at = `${file}:${lineOf(source, node.name)} ${node.name.text}`;
    const entries = decoratorNames(node).filter((name) => entryDecorators.includes(name));
    const invokes = methodsOf(node).filter((method) => method.name.getText(source) === "invoke");
    const problems: string[] = [];
    if (entries.length !== 1) problems.push(`${at} needs exactly one of @${entryDecorators.join(", @")}`);
    if (invokes.length !== 1) problems.push(`${at} needs exactly one method invoke`);
    return problems.map((problem) => ({ place: file, problem }));
  });
}

export function interactorDecoratorFindings(file: string, text = readSourceText(file)): Finding[] {
  const source = parseSource(file, text);
  return classesOf(source).flatMap((node) =>
    methodsOf(node).flatMap((method) => {
      const place = `${file}:${lineOf(source, method.name)}`;
      const at = `${place} ${node.name?.text ?? "class"}.${method.name.getText(source)}`;
      const names = decoratorNames(method);
      const [transaction, output] = [names.indexOf("Transaction"), names.indexOf("ValidateOutput")];
      const problems: string[] = [];
      if (output !== -1 && transaction > output)
        problems.push(`${at} checks its output after the transaction, put @Transaction above @ValidateOutput`);
      if (names.includes("Validate") && names.includes("Enforce"))
        problems.push(`${at} carries both @Validate and @Enforce`);
      return problems.map((problem) => ({ place: file, problem }));
    }),
  );
}

const isInvariant = (thrown: ts.Expression) =>
  ts.isNewExpression(thrown) && ts.isIdentifier(thrown.expression) && thrown.expression.text === "Error";

const isMadeBy = (thrown: ts.Expression, helpers: readonly string[]) =>
  ts.isCallExpression(thrown) && ts.isIdentifier(thrown.expression) && helpers.includes(thrown.expression.text);

function isCaught(thrown: ts.Expression): boolean {
  if (!ts.isIdentifier(thrown)) return false;
  for (let node: ts.Node = thrown; !ts.isClassDeclaration(node) && !ts.isSourceFile(node); node = node.parent)
    if (ts.isCatchClause(node) && node.variableDeclaration?.name.getText() === thrown.text) return true;
  return false;
}

function isParameter(thrown: ts.Expression): boolean {
  if (!ts.isIdentifier(thrown)) return false;
  let node: ts.Node = thrown;
  while (!ts.isFunctionLike(node) && !ts.isSourceFile(node)) node = node.parent;
  return ts.isFunctionLike(node) && node.parameters.some((parameter) => parameter.name.getText() === thrown.text);
}

export function thrownFailureFindings(
  file: string,
  { entryDecorators, helpers = [] }: { entryDecorators: readonly string[]; helpers?: readonly string[] },
  text = readSourceText(file),
): Finding[] {
  const source = parseSource(file, text);
  const returnsFailures = (node: ts.ClassLikeDeclaration) =>
    decoratorNames(node).some((name) => entryDecorators.includes(name));
  if (!classesOf(source).some(returnsFailures)) return [];

  const mayLeaveClass: MayBeThrown = (thrown) => isInvariant(thrown) || isCaught(thrown);
  const mayLeaveHelper: MayBeThrown = (thrown) =>
    mayLeaveClass(thrown) || isParameter(thrown) || isMadeBy(thrown, helpers);
  const ruleIn = (node: ts.Node, around: MayBeThrown): MayBeThrown => {
    if (!ts.isClassLike(node)) return around;
    if (returnsFailures(node)) return mayLeaveClass;
    return ts.isSourceFile(node.parent) ? () => true : around;
  };

  const found: Finding[] = [];
  const visit = (node: ts.Node, around: MayBeThrown) => {
    const mayBeThrown = ruleIn(node, around);
    if (ts.isThrowStatement(node) && !mayBeThrown(node.expression))
      found.push({ place: file, problem: `${file}:${lineOf(source, node)} throws a failure, return it as a result` });
    ts.forEachChild(node, (child) => visit(child, mayBeThrown));
  };
  visit(source, mayLeaveHelper);
  return found;
}
