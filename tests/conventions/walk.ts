import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

import ts from "typescript";

export const REPO_ROOT = join(__dirname, "..", "..");

export const REPO_SCAN_TIMEOUT_MS = 60_000;

const SKIPPED_NAMES = new Set([
  "node_modules",
  "generated",
  "coverage",
  "playwright-report",
  "test-results",
  ".claude",
  ".git",
  ".next",
  ".runs",
  ".source",
]);

const SKIPPED_PATHS = new Set(["app/.well-known/workflow", "legacy", "reference"]);

const listedFiles = new Map<string, string[]>();
const fileTexts = new Map<string, string>();
const parsedSources = new Map<string, ts.SourceFile>();

const repoPath = (path: string) => relative(REPO_ROOT, path).split(sep).join("/");

function listFiles(root: string): string[] {
  const cached = listedFiles.get(root);
  if (cached) return cached;
  if (!existsSync(root)) throw new Error(`${root} does not exist, a rule over it would check nothing`);

  const found: string[] = [];
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (SKIPPED_NAMES.has(entry.name) || SKIPPED_PATHS.has(repoPath(path))) continue;
      if (entry.isDirectory()) visit(path);
      else found.push(path);
    }
  };
  visit(root);
  listedFiles.set(root, found);
  return found;
}

export function walkFiles(root: string, matches: (path: string) => boolean): string[] {
  return listFiles(root).filter(matches);
}

export function repoFiles(directories: readonly string[], pattern: RegExp): string[] {
  return directories
    .flatMap((directory) => walkFiles(join(REPO_ROOT, directory), (path) => pattern.test(path)))
    .map(repoPath);
}

export function readSourceText(path: string): string {
  const absolute = isAbsolute(path) ? path : join(REPO_ROOT, path);
  const cached = fileTexts.get(absolute);
  if (cached !== undefined) return cached;

  const text = readFileSync(absolute, "utf8");
  fileTexts.set(absolute, text);
  return text;
}

function scriptKindOf(fileName: string): ts.ScriptKind {
  if (fileName.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (fileName.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(fileName)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export function parseSource(
  fileName: string,
  text = readSourceText(fileName),
  kind = scriptKindOf(fileName),
): ts.SourceFile {
  const key = `${kind}:${fileName}`;
  const cached = parsedSources.get(key);
  if (cached?.text === text) return cached;

  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  parsedSources.set(key, source);
  return source;
}

export function isTestPath(file: string): boolean {
  return file.includes("__tests__/") || file.startsWith("tests/") || /\.test\.tsx?$/.test(file);
}

export function hasDirective(file: string, name: "use client" | "use server", text = readSourceText(file)): boolean {
  return new RegExp(`^\\s*["']${name}["']`, "mu").test(text.slice(0, 400));
}
