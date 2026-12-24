import type ts from "typescript";

export type Finding = { place: string; problem: string };

export const lineOf = (source: ts.SourceFile, node: ts.Node) =>
  source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

export const problemsOf = (findings: readonly Finding[]) => findings.map(({ problem }) => problem);
