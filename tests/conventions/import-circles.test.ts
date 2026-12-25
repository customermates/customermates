import { describe, expect, it } from "vitest";

import {
  type ModuleGraph,
  fixtureGraph,
  isModuleSource,
  isTestFile,
  repositoryGraph,
  runtimeTargets,
} from "./module-graph";
import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

/** It builds every interactor, repository and service, and most of them read each other from it, inside a function. */
const CONTAINER = "core/di.ts";

const applicationModules = () =>
  repoFiles(APPLICATION_DIRECTORIES, /./).filter((file) => isModuleSource(file) && !isTestFile(file));

/** A way through the files from one back to itself, for each place where a walk comes upon one. */
function importCircles(graph: ModuleGraph, files: readonly string[]): string[] {
  const inside = new Set(files);
  const left = new Set<string>();
  const circles: string[] = [];
  const visit = (file: string, way: readonly string[]) => {
    if (left.has(file)) return;
    if (way.includes(file)) {
      circles.push([...way.slice(way.indexOf(file)), file].join(" -> "));
      return;
    }
    for (const target of runtimeTargets(graph, file)) if (inside.has(target)) visit(target, [...way, file]);
    left.add(file);
  };
  for (const file of files) visit(file, []);
  return circles;
}

describe("a walk along the imports", () => {
  const circlesOf = (files: Record<string, string>) => importCircles(fixtureGraph(files), Object.keys(files));

  it("finds the way back over any number of files, by any kind of import that runs", () => {
    expect(
      circlesOf({
        "core/one.ts": 'import { two } from "./two";\nexport const one = two;\n',
        "core/two.ts": 'export { three as two } from "@/core/three";\n',
        "core/three.ts": 'export const three = () => import("./one");\n',
        "core/self.ts": 'import * as self from "./self";\nexport const names = Object.keys(self);\n',
      }),
    ).toEqual(["core/one.ts -> core/two.ts -> core/three.ts -> core/one.ts", "core/self.ts -> core/self.ts"]);
  });

  it("lets two files name each other's types and two ways lead to the same file", () => {
    expect(
      circlesOf({
        "core/record.ts":
          'import type { Field } from "./field";\nimport { key } from "./key";\nexport const record = key;\n',
        "core/field.ts":
          'import { record } from "./record";\nimport { key } from "./key";\nexport const field = [record, key];\n',
        "core/key.ts": "export const key = 1;\n",
      }),
    ).toEqual([]);
  });
});

describe("imports in a circle", () => {
  it(
    "lets no file of the application load itself again, except through the container",
    () => {
      const files = applicationModules();
      const circles = importCircles(
        repositoryGraph(),
        files.filter((file) => file !== CONTAINER),
      );
      expect(circles, "move what both files need into a third one that loads neither").toEqual([]);
      expect(importCircles(repositoryGraph(), files), `${CONTAINER} needs no exception any more`).not.toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
