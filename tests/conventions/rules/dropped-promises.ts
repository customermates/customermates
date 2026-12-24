import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { type Finding, lineOf } from "./finding";

const LIFECYCLE_HANDLERS = new Set([
  "onAbort",
  "onCanPlay",
  "onCanPlayThrough",
  "onDurationChange",
  "onEmptied",
  "onEnded",
  "onError",
  "onLoad",
  "onLoadedData",
  "onLoadedMetadata",
  "onProgress",
  "onStalled",
  "onSuspend",
  "onWaiting",
]);

function userHandlerOf(node: ts.Node, source: ts.SourceFile): string | undefined {
  let current = node.parent;
  while (!ts.isSourceFile(current)) {
    if (ts.isJsxAttribute(current) || ts.isPropertyAssignment(current)) {
      const name = current.name.getText(source).replace(/^['"]|['"]$/g, "");
      return /^on[A-Z]/.test(name) && !LIFECYCLE_HANDLERS.has(name) ? name : undefined;
    }
    current = current.parent;
  }
  return undefined;
}

const endsInCatch = (promise: ts.Expression) =>
  ts.isCallExpression(promise) &&
  ts.isPropertyAccessExpression(promise.expression) &&
  promise.expression.name.text === "catch";

export function droppedPromises(file: string, text = readSourceText(file)): Finding[] {
  const source = parseSource(file, text);
  const found: Finding[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVoidExpression(node)) {
      const handler = userHandlerOf(node, source);
      const dropped = node.getText(source).replace(/\s+/g, " ");
      if (handler || !endsInCatch(node.expression)) {
        const place = `${file}:${lineOf(source, node)}`;
        found.push({ place: file, problem: `${place} ${handler ? `${handler}: ` : ""}${dropped}` });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  return found;
}
