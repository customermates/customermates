import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { lineOf, type Finding } from "./finding";

const THROWING_QUERY = /^find(First|Unique)OrThrow$/;
const WRITE_OF_ONE_ROW = /^(update|delete)$/;
const NOT_FOUND = /not\s?found/i;
const SAYS_OR_THROW = /OrThrow(?=[A-Z]|$)/;

const isPrivate = (node: ts.MethodDeclaration) =>
  Boolean(node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword));

const nameIn = (node: ts.Node) => (ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : "");

const calledMethod = (node: ts.Node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";

function contains(body: ts.Node, matches: (node: ts.Node) => boolean): boolean {
  return matches(body) || Boolean(ts.forEachChild(body, (child) => contains(child, matches)));
}

export function orThrowNameFindings(file: string, text = readSourceText(file)): Finding[] {
  const source = parseSource(file, text);
  const found: Finding[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isMethodDeclaration(node) && node.body && ts.isIdentifier(node.name)) {
      const at = `${file}:${lineOf(source, node.name)} ${node.name.text}`;
      const named = SAYS_OR_THROW.test(node.name.text);
      const missesRow = contains(
        node.body,
        (part) =>
          THROWING_QUERY.test(nameIn(part)) ||
          (ts.isThrowStatement(part) &&
            ts.isNewExpression(part.expression) &&
            NOT_FOUND.test(part.expression.getText(source))),
      );
      const mayThrow = contains(
        node.body,
        (part) =>
          ts.isThrowStatement(part) || SAYS_OR_THROW.test(nameIn(part)) || WRITE_OF_ONE_ROW.test(calledMethod(part)),
      );
      if (missesRow && !named && !isPrivate(node))
        found.push({ place: file, problem: `${at} throws on a missing row, name it *OrThrow` });
      if (named && !mayThrow) found.push({ place: file, problem: `${at} never throws, leave OrThrow out of its name` });
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  return found;
}
