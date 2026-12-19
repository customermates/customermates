import { existsSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { type ModuleGraph, fixtureGraph, isModuleSource, repositoryGraph, runtimeSpecifiers } from "./module-graph";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const RECORD_ENGINE = "features/records";
const RECORD_HISTORY = "features/activities";
const RECORD_HISTORY_FILES = [
  "activities.schema.ts",
  "activity-kinds.ts",
  "activity-record-refs.ts",
  "configuration-activity.ts",
  "get-record-activities.interactor.ts",
  "get-record-activity-presentation.interactor.ts",
  "get-trashed-record-activities.interactor.ts",
  "link-changes.ts",
  "prisma-record-activities.repository.ts",
  "record-activities.repo.ts",
  "record-activities.schema.ts",
  "record-activity-query.ts",
  "record-activity-sources.ts",
  "record-activity-view.ts",
  "system-actor-process.ts",
  "system-audit-events.ts",
];
const COMPOSITION_ROOT = "core/di.ts";
const RESPONSE_SCHEMA_EDGES = new Set([
  "features/activities/activities.schema.ts -> ee/messaging/activities/messaging-activity.schema.ts",
]);

const toRepoPath = (path: string) => relative(REPO_ROOT, path).split(sep).join("/");
const isTestFile = (file: string) => file.split("/").includes("__tests__") || /\.test\.[cm]?[jt]sx?$/.test(file);
const isEnterprise = (file: string) => file.startsWith("ee/");

function sourceFiles(root: string): string[] {
  return walkFiles(join(REPO_ROOT, root), isModuleSource)
    .map(toRepoPath)
    .filter((file) => !isTestFile(file))
    .sort();
}

function runtimeTargets(graph: ModuleGraph, file: string): string[] {
  return runtimeSpecifiers(graph.source(file))
    .map((specifier) => graph.resolve(file, specifier))
    .filter(isModuleSource);
}

function directEnterpriseEdges(graph: ModuleGraph, files: readonly string[]): string[] {
  return files.flatMap((file) =>
    runtimeTargets(graph, file)
      .filter(isEnterprise)
      .map((target) => `${file} -> ${target}`)
      .filter((entry) => !RESPONSE_SCHEMA_EDGES.has(entry)),
  );
}

function staleResponseSchemaEdges(graph: ModuleGraph): string[] {
  return [...RESPONSE_SCHEMA_EDGES].filter((entry) => {
    const [file, target] = entry.split(" -> ");
    return !runtimeTargets(graph, file).includes(target);
  });
}

function enterpriseChain(graph: ModuleGraph, start: string, clean: Set<string>): string[] | null {
  const parents = new Map<string, string>();
  const queue = [start];
  const seen = new Set(queue);
  while (queue.length) {
    const file = queue.shift()!;
    if (isEnterprise(file)) {
      const chain = [file];
      for (let step = parents.get(file); step; step = parents.get(step)) chain.unshift(step);
      return chain;
    }
    if (clean.has(file)) continue;
    for (const target of runtimeTargets(graph, file)) {
      if (target === COMPOSITION_ROOT || seen.has(target)) continue;
      if (RESPONSE_SCHEMA_EDGES.has(`${file} -> ${target}`)) continue;
      seen.add(target);
      parents.set(target, file);
      queue.push(target);
    }
  }
  for (const file of seen) clean.add(file);
  return null;
}

function enterpriseChains(graph: ModuleGraph, files: readonly string[]): string[] {
  const clean = new Set<string>();
  return files.flatMap((file) => {
    const chain = enterpriseChain(graph, file, clean);
    return chain ? [chain.join(" -> ")] : [];
  });
}

const PROVIDER = "ee/messaging/provider.ts";
const PROVIDER_SOURCE = "export type LinkedinProduct = string;\nexport const isSocialProvider = () => true;\n";

describe("ee licence boundary resolves modules like TypeScript", () => {
  it("finds run-time imports from ee/ through the alias, baseUrl, relative paths, dynamic import and require", () => {
    const graph = fixtureGraph({
      [PROVIDER]: PROVIDER_SOURCE,
      "features/records/base-url.ts": 'export { isSocialProvider } from "ee/messaging/provider";\n',
      "features/records/alias.ts": "import { isSocialProvider } from '@/ee/messaging/provider';\nisSocialProvider();\n",
      "features/records/relative.ts": 'export * from "../../ee/messaging/provider";\n',
      "features/records/dynamic.ts": 'export const load = () => import("ee/messaging/provider");\n',
      "features/records/required.ts": 'export const provider = require("@/ee/messaging/provider");\n',
      "features/records/mixed.ts":
        'export { type LinkedinProduct, isSocialProvider } from "@/ee/messaging/provider";\n',
    });
    expect(
      directEnterpriseEdges(graph, [
        "features/records/base-url.ts",
        "features/records/alias.ts",
        "features/records/relative.ts",
        "features/records/dynamic.ts",
        "features/records/required.ts",
        "features/records/mixed.ts",
      ]),
    ).toEqual([
      `features/records/base-url.ts -> ${PROVIDER}`,
      `features/records/alias.ts -> ${PROVIDER}`,
      `features/records/relative.ts -> ${PROVIDER}`,
      `features/records/dynamic.ts -> ${PROVIDER}`,
      `features/records/required.ts -> ${PROVIDER}`,
      `features/records/mixed.ts -> ${PROVIDER}`,
    ]);
  });

  it("allows imports and re-exports that are type-only as a whole or in every specifier", () => {
    const graph = fixtureGraph({
      [PROVIDER]: PROVIDER_SOURCE,
      "features/records/types.ts": [
        'export { type LinkedinProduct } from "@/ee/messaging/provider";',
        'export type { LinkedinProduct as Product } from "ee/messaging/provider";',
        'import type { LinkedinProduct as A } from "@/ee/messaging/provider";',
        'import { type LinkedinProduct as B } from "ee/messaging/provider";',
        'export type C = import("@/ee/messaging/provider").LinkedinProduct | A | B;',
      ].join("\n"),
    });
    expect(directEnterpriseEdges(graph, ["features/records/types.ts"])).toEqual([]);
    expect(enterpriseChains(graph, ["features/records/types.ts"])).toEqual([]);
  });

  it("follows run-time imports through open-core files but not through type-only ones", () => {
    const graph = fixtureGraph({
      [PROVIDER]: PROVIDER_SOURCE,
      "core/messaging.ts": 'export { isSocialProvider } from "ee/messaging/provider";\n',
      "core/messaging-types.ts": 'export { type LinkedinProduct } from "@/ee/messaging/provider";\n',
      "features/records/engine.ts": 'import { isSocialProvider } from "core/messaging";\nisSocialProvider();\n',
      "features/records/typed.ts": 'export { isSocialProvider } from "@/core/messaging-types";\n',
      "features/records/wired.ts": 'export { container } from "@/core/di";\n',
      [COMPOSITION_ROOT]: 'export { isSocialProvider as container } from "@/ee/messaging/provider";\n',
    });
    expect(
      enterpriseChains(graph, ["features/records/engine.ts", "features/records/typed.ts", "features/records/wired.ts"]),
    ).toEqual([`features/records/engine.ts -> core/messaging.ts -> ${PROVIDER}`]);
  });

  it("follows run-time imports through local JavaScript files, which TypeScript resolves with allowJs", () => {
    const graph = fixtureGraph({
      [PROVIDER]: PROVIDER_SOURCE,
      "features/records/bridge.js": 'export { isSocialProvider } from "../../ee/messaging/provider";\n',
      "lib/bridge.mjs": 'export { isSocialProvider } from "@/ee/messaging/provider";\n',
      "lib/required.cjs": 'module.exports = require("@/ee/messaging/provider");\n',
      "lib/view.jsx":
        'export { isSocialProvider } from "@/ee/messaging/provider";\nexport const View = () => <div />;\n',
      "features/records/via-js.ts": 'export { isSocialProvider } from "./bridge";\n',
      "features/records/via-mjs.ts": 'export { isSocialProvider } from "@/lib/bridge.mjs";\n',
      "features/records/via-cjs.ts": 'export const provider = require("@/lib/required.cjs");\n',
      "features/records/via-jsx.tsx": 'export { View } from "@/lib/view";\n',
    });
    expect(directEnterpriseEdges(graph, ["features/records/bridge.js"])).toEqual([
      `features/records/bridge.js -> ${PROVIDER}`,
    ]);
    expect(
      enterpriseChains(graph, [
        "features/records/via-js.ts",
        "features/records/via-mjs.ts",
        "features/records/via-cjs.ts",
        "features/records/via-jsx.tsx",
      ]),
    ).toEqual([
      `features/records/via-js.ts -> features/records/bridge.js -> ${PROVIDER}`,
      `features/records/via-mjs.ts -> lib/bridge.mjs -> ${PROVIDER}`,
      `features/records/via-cjs.ts -> lib/required.cjs -> ${PROVIDER}`,
      `features/records/via-jsx.tsx -> lib/view.jsx -> ${PROVIDER}`,
    ]);
  });

  it("keeps response schema edges allowed", () => {
    const [entry] = RESPONSE_SCHEMA_EDGES;
    const [file, target] = entry.split(" -> ");
    const graph = fixtureGraph({ [target]: "export const schema = {};\n", [file]: `export * from "@/${target}";\n` });
    expect(directEnterpriseEdges(graph, [file])).toEqual([]);
    expect(enterpriseChains(graph, [file])).toEqual([]);
    expect(staleResponseSchemaEdges(graph)).toEqual([]);
  });
});

describe("ee licence boundary", () => {
  it(
    "keeps the record engine and record history free of run-time imports from ee/",
    () => {
      const graph = repositoryGraph();
      const files = [...sourceFiles(RECORD_ENGINE), ...sourceFiles(RECORD_HISTORY)];
      expect(
        directEnterpriseEdges(graph, files),
        "type-only imports from ee/ are allowed; invert run-time ones through a port",
      ).toEqual([]);
      expect(staleResponseSchemaEdges(graph), "remove response schema edges that no longer exist").toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "keeps the record engine runnable without ee/ through everything it imports at run time",
    () => {
      const files = [...sourceFiles(RECORD_ENGINE), ...sourceFiles(RECORD_HISTORY)];
      expect(enterpriseChains(repositoryGraph(), files)).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("keeps record history in open core, outside ee/", () => {
    const missing = RECORD_HISTORY_FILES.filter((name) => !existsSync(join(REPO_ROOT, RECORD_HISTORY, name)));
    expect(missing).toEqual([]);
    const history = new Set(RECORD_HISTORY_FILES);
    const inEnterprise = sourceFiles("ee").filter((file) => history.has(basename(file)));
    expect(inEnterprise).toEqual([]);
  });
});
