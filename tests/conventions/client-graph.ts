import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import { REPO_ROOT, walkFiles } from "./walk";

// The files of a route folder, from which a walk starts. `deep: false` takes only the folder's own files.
export function routeSources(folder: string, { deep = true } = {}): string[] {
  return walkFiles(join(REPO_ROOT, folder), (path) => /\.tsx?$/u.test(path))
    .map((path) => relative(REPO_ROOT, path))
    .filter((path) => !path.split(sep).includes("__tests__"))
    .filter((path) => deep || !relative(folder, path).includes(sep));
}

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", "/index.tsx", "/index.ts", "/index.js", "/index.mjs"];

const sources = new Map<string, string>();

function read(file: string): string {
  const cached = sources.get(file);
  if (cached !== undefined) return cached;
  const source = readFileSync(file, "utf8");
  sources.set(file, source);
  return source;
}

function directive(file: string, name: "use client" | "use server"): boolean {
  return new RegExp(`^\\s*["']${name}["']`, "mu").test(read(file).slice(0, 400));
}

function resolveImport(specifier: string, fromFile: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = join(REPO_ROOT, specifier.slice(2));
  else if (specifier.startsWith("./") || specifier.startsWith("../")) base = resolve(dirname(fromFile), specifier);
  else return null;

  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return existsSync(base) && statSync(base).isFile() ? base : null;
}

type Edge = { specifier: string; typeOnly: boolean; dynamic: boolean };

const NAMED_FROM = /(import\s[^"']*?|export\s+(?:type\s+)?(?:\*[^"'{;]*|\{[^}]*\}))\s*from\s*["']([^"']+)["']/u;
const UNNAMED_IMPORT = /import\s*["']([^"']+)["']/u;

function isTypeOnly(statement: string): boolean {
  if (/^\w+\s+type\s/u.test(statement)) return true;
  const names = /^\w+\s*\{([^}]*)\}$/u.exec(statement)?.[1].split(",") ?? [];
  const given = names.map((name) => name.trim()).filter(Boolean);
  return given.length > 0 && given.every((name) => name.startsWith("type "));
}

function edges(file: string): Edge[] {
  const source = read(file);
  const found: Edge[] = [];
  const statement = new RegExp(`${NAMED_FROM.source}|${UNNAMED_IMPORT.source}`, "gu");
  let match: RegExpExecArray | null;
  while ((match = statement.exec(source)) !== null)
    found.push({ specifier: match[2] ?? match[3], typeOnly: isTypeOnly(match[1] ?? ""), dynamic: false });
  const lazy = /\bimport\(\s*["']([^"']+)["']\s*\)/gu;
  while ((match = lazy.exec(source)) !== null) found.push({ specifier: match[1], typeOnly: false, dynamic: true });
  return found;
}

export type ImportGraph = { packages: Map<string, string[]>; files: Set<string> };

function importGraph(
  entries: readonly string[],
  { browser, followLazy }: { browser: boolean; followLazy: boolean },
): ImportGraph {
  const packages = new Map<string, string[]>();
  const files = new Set<string>();
  const seen = new Map<string, string | null>();
  const queue: { file: string; counts: boolean }[] = [];

  for (const entry of entries) {
    const file = join(REPO_ROOT, entry);
    if (!existsSync(file)) continue;
    const counts = !browser || directive(file, "use client");
    seen.set(`${file}|${counts}`, null);
    queue.push({ file, counts });
  }

  const chainTo = (state: string): string[] => {
    const chain: string[] = [];
    let cursor: string | null | undefined = state;
    while (cursor) {
      chain.unshift(relative(REPO_ROOT, cursor.slice(0, cursor.lastIndexOf("|"))));
      cursor = seen.get(cursor);
    }
    return chain;
  };

  while (queue.length > 0) {
    const { file, counts } = queue.shift()!;
    if (counts) files.add(relative(REPO_ROOT, file));
    for (const { specifier, typeOnly, dynamic } of edges(file)) {
      if (typeOnly || (dynamic && !followLazy)) continue;
      const resolved = resolveImport(specifier, file);
      if (resolved === null) {
        if (counts && !packages.has(specifier)) packages.set(specifier, chainTo(`${file}|${counts}`));
        continue;
      }
      if (browser && directive(resolved, "use server")) continue;
      const nextCounts = counts || directive(resolved, "use client");
      const state = `${resolved}|${nextCounts}`;
      if (seen.has(state)) continue;
      seen.set(state, `${file}|${counts}`);
      queue.push({ file: resolved, counts: nextCounts });
    }
  }

  return { packages, files };
}

// A module enters the browser bundle once any path to it has crossed a "use client" boundary.
// "use server" files stop the walk: Next replaces those imports with a network reference.
// `import()` stops it too, because that chunk is fetched on demand and not in the first load;
// `followLazy` walks on through it, for questions about everything a page can show.
export function clientGraph(entries: readonly string[], { followLazy = false } = {}): ImportGraph {
  return importGraph(entries, { browser: true, followLazy });
}

// What a server module loads with itself: every file counts, and only `import()` stops the walk.
export function serverGraph(entries: readonly string[]): ImportGraph {
  return importGraph(entries, { browser: false, followLazy: false });
}

export function reachedBy(graph: ImportGraph, id: string): string[] | null {
  for (const [specifier, chain] of graph.packages)
    if (specifier === id || specifier.startsWith(`${id}/`)) return [...chain, specifier];

  for (const file of graph.files) if (file === id || file.startsWith(id)) return [file];

  return null;
}
