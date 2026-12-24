import { dirname, join, normalize } from "node:path";

import ts from "typescript";
import { expect } from "vitest";

import { moduleReferences } from "./module-graph";
import { outsideExceptions } from "./open-places";
import type { Finding as RuleFinding } from "./rules/finding";
import { isPublicFile, pageFiles } from "./scan-directories";
import { parseSource, readSourceText } from "./walk";

export type SourceFile = { file: string; text: string; ast: ts.SourceFile };

export type Finding = { file: string; line: number; snippet: string };

export type Allowlist = Readonly<Record<string, string>>;

export const isPublicSource = ({ file }: SourceFile) => isPublicFile(file);

/** What draws the pages, the public ones included. */
export const PAGE_SOURCES: SourceFile[] = pageFiles().map((file) => ({
  file,
  text: readSourceText(file),
  ast: parseSource(file),
}));

/** What draws the app. */
export const PRODUCT_SOURCES: SourceFile[] = PAGE_SOURCES.filter((source) => !isPublicSource(source));

export function sourceFromText(file: string, text: string): SourceFile {
  return { file, text, ast: parseSource(file, text, ts.ScriptKind.TSX) };
}

export function finding(source: SourceFile, position: number, snippet: string): Finding {
  const line = source.ast.getLineAndCharacterOfPosition(position).line + 1;
  return { file: source.file, line, snippet: snippet.replace(/\s+/g, " ").slice(0, 140) };
}

export function visit(node: ts.Node, callback: (node: ts.Node) => void) {
  callback(node);
  node.forEachChild((child) => visit(child, callback));
}

export function patternFindings(sources: SourceFile[], pattern: RegExp): Finding[] {
  const flags = `${pattern.flags.replace(/[gy]/g, "")}g`;
  return sources.flatMap((source) =>
    [...source.text.matchAll(new RegExp(pattern.source, flags))].map((match) =>
      finding(source, match.index ?? 0, match[0]),
    ),
  );
}

export function resolvedSpecifier(source: SourceFile, specifier: string) {
  if (!specifier.startsWith(".")) return specifier;
  return `@/${normalize(join(dirname(source.file), specifier)).split("\\").join("/")}`;
}

/** Everything the files take from the modules that match, with the names they take. */
export function importsFrom(sources: SourceFile[], modules: RegExp) {
  return sources.flatMap((source) =>
    moduleReferences(source.ast)
      .map((reference) => ({
        file: source.file,
        line: reference.line,
        specifier: resolvedSpecifier(source, reference.specifier),
        names: reference.names.map(({ name }) => name),
      }))
      .filter(({ specifier }) => modules.test(specifier)),
  );
}

export function importFindings(sources: SourceFile[], modules: RegExp): Finding[] {
  return importsFrom(sources, modules).map(({ file, line, specifier }) => ({
    file,
    line,
    snippet: `import ${specifier}`,
  }));
}

export function tagNameOf(node: ts.Node) {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  return undefined;
}

export function attributesOf(node: ts.JsxElement | ts.JsxSelfClosingElement) {
  const opening = ts.isJsxElement(node) ? node.openingElement : node;
  return opening.attributes;
}

export function formatFindings(findings: Finding[]) {
  return findings.map(({ file, line, snippet }) => `${file}:${line}: ${snippet}`);
}

/** The findings as `openPlaces` counts them. */
export function placesOf(findings: Finding[]): RuleFinding[] {
  return findings.map((found) => ({ place: found.file, problem: formatFindings([found])[0] }));
}

export function expectNoFindings(findings: Finding[]) {
  expect(formatFindings(findings)).toEqual([]);
}

/** Every finding lies in a file that is listed with its reason, and every listed file still has one. */
export function enforce(findings: Finding[], allowlist: Allowlist) {
  expect(outsideExceptions(placesOf(findings), allowlist)).toEqual([]);
}
