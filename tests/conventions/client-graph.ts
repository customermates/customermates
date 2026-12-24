import { posix } from "node:path";

import { type ModuleGraph, isModuleSource, repositoryGraph, targetOf } from "./module-graph";
import { hasDirective, isTestPath, repoFiles } from "./walk";

// The files of a route folder, from which a walk starts. `deep: false` takes only the folder's own files.
export function routeSources(folder: string, { deep = true } = {}): string[] {
  return repoFiles([folder], /\.tsx?$/u).filter(
    (file) => !isTestPath(file) && (deep || posix.dirname(file) === folder),
  );
}

const ROUTE_FILE = /(?:^|\/)(?:default|error|layout|loading|not-found|page|template)\.tsx$/u;

// The files of a folder and everything below it that Next itself starts from.
export function routeFiles(folder: string): string[] {
  return routeSources(folder).filter((file) => ROUTE_FILE.test(file));
}

export type ImportGraph = {
  packages: Map<string, string[]>;
  files: Set<string>;
  // The files from an entry to this one, each of which imports the next.
  chainTo(file: string): string[];
};

type Step = { file: string; counts: boolean; from?: Step };

function chainOf(step: Step | undefined): string[] {
  const chain: string[] = [];
  for (let at = step; at; at = at.from) chain.unshift(at.file);
  return chain;
}

function importGraph(
  entries: readonly string[],
  { browser, followLazy, graph }: { browser: boolean; followLazy: boolean; graph: ModuleGraph },
): ImportGraph {
  const packages = new Map<string, string[]>();
  const files = new Map<string, Step>();
  const seen = new Set<string>();
  const queue: Step[] = [];
  const startsWith = (file: string, name: "use client" | "use server") =>
    isModuleSource(file) && hasDirective(file, name, graph.text(file));
  const enter = (file: string, from?: Step) => {
    const counts = !browser || Boolean(from?.counts) || startsWith(file, "use client");
    const state = `${file}|${counts}`;
    if (!seen.has(state)) queue.push({ file, counts, from });
    seen.add(state);
  };

  for (const entry of entries) {
    if (!graph.exists(entry)) throw new Error(`${entry} does not exist, a walk from there would check nothing`);
    enter(entry);
  }
  for (const step of queue) {
    if (step.counts && !files.has(step.file)) files.set(step.file, step);
    if (!isModuleSource(step.file)) continue;
    for (const { specifier, typeOnly, lazy } of graph.references(step.file)) {
      if (typeOnly || (lazy && !followLazy)) continue;
      const target = targetOf(graph, step.file, specifier);
      if (target === undefined || !graph.exists(target)) {
        if (step.counts && !packages.has(specifier)) packages.set(specifier, chainOf(step));
      } else if (!browser || !startsWith(target, "use server")) enter(target, step);
    }
  }

  return { packages, files: new Set(files.keys()), chainTo: (file) => chainOf(files.get(file)) };
}

// A module enters the browser bundle once any path to it has crossed a "use client" boundary.
// "use server" files stop the walk: Next replaces those imports with a network reference.
// `import()` stops it too, because that chunk is fetched on demand and not in the first load;
// `followLazy` walks on through it, for questions about everything a page can show.
export function clientGraph(
  entries: readonly string[],
  { followLazy = false, graph = repositoryGraph() } = {},
): ImportGraph {
  return importGraph(entries, { browser: true, followLazy, graph });
}

// What a server module loads with itself: every file counts, and only `import()` stops the walk.
export function serverGraph(
  entries: readonly string[],
  { followLazy = false, graph = repositoryGraph() } = {},
): ImportGraph {
  return importGraph(entries, { browser: false, followLazy, graph });
}

export function reachedBy(graph: ImportGraph, id: string): string[] | null {
  for (const [specifier, chain] of graph.packages)
    if (specifier === id || specifier.startsWith(`${id}/`)) return [...chain, specifier];

  const file = [...graph.files].find((path) => path.startsWith(id));
  return file === undefined ? null : graph.chainTo(file);
}
