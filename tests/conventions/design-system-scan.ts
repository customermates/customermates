import { dirname, join, normalize } from "node:path";

import ts from "typescript";
import { expect } from "vitest";

import { moduleReferences } from "./module-graph";
import { UI_DIRECTORIES } from "./scan-directories";
import { isTestPath, parseSource, readSourceText, repoFiles } from "./walk";

const NON_PRODUCT_PREFIXES = [
  "app/[locale]/(static)/",
  "app/[locale]/(public)/",
  "app/[locale]/(entry)/",
  "app/[locale]/(protected)/w/[workspace]/test/",
  "app/api/",
  "components/docs/",
  "components/marketing/",
  "components/emails/",
  "components/acquisition/",
  "components/seo/",
  "app/components/acquisition/",
  "app/components/public-navigation/",
  "app/components/footer/",
  "app/components/navigation/public-scrollport",
  "app/og/",
];

export type SourceFile = { file: string; text: string; ast: ts.SourceFile };

export type Finding = { file: string; line: number; snippet: string };

export type Allowlist = Readonly<Record<string, string>>;

export const PRODUCT_SOURCES: SourceFile[] = repoFiles([...UI_DIRECTORIES, "constants"], /\.tsx?$/)
  .filter((file) => !isTestPath(file) && !NON_PRODUCT_PREFIXES.some((prefix) => file.startsWith(prefix)))
  .map((file) => ({ file, text: readSourceText(file), ast: parseSource(file) }));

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

export function expectNoFindings(findings: Finding[]) {
  expect(formatFindings(findings)).toEqual([]);
}

/** Every finding lies in a file that is listed with its reason, and every listed file still has one. */
export function enforce(findings: Finding[], allowlist: Allowlist) {
  const found = new Set(findings.map(({ file }) => file));
  expect(formatFindings(findings.filter(({ file }) => !(file in allowlist)))).toEqual([]);
  expect(Object.keys(allowlist).filter((file) => !found.has(file))).toEqual([]);
}
