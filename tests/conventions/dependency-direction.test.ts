import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import {
  type ModuleGraph,
  fixtureGraph,
  isModuleSource,
  isTestFile,
  moduleReferences,
  repositoryGraph,
} from "./module-graph";
import { hasDirective, REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const RULE = "import/no-restricted-paths";
const ESLINT_CONFIG = ".eslintrc.json";
const LINTED_EXTENSIONS = ["ts", "tsx"];
const TEST_FILE_GLOBS = ["**/__tests__/**", ...LINTED_EXTENSIONS.map((extension) => `**/*.test.${extension}`)];

const FORBIDDEN_SOURCES: Readonly<Record<string, readonly string[]>> = {
  components: ["app"],
  features: ["app", "components"],
  ee: ["app", "components"],
  workflows: ["app", "components"],
  core: ["app", "components", "features", "ee"],
};

const COMPOSITION_ROOTS: Readonly<Record<string, readonly string[]>> = {
  "core/di.ts": ["features", "ee"],
  "core/openapi/openapi-spec.ts": ["features", "ee"],
  "core/fumadocs/mdx-components.tsx": ["components", "features"],
};

/** A mail template is rendered on the server and is no screen, so the domain reads this one folder of the components. */
const READABLE_FOLDERS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  features: { components: ["./emails"] },
  ee: { components: ["./emails"] },
};

type Zone = { except?: string[]; from: string; target: string; message?: string };
type RuleSetting = "off" | ["error", { zones: Zone[] }];
type Override = { excludedFiles?: string[]; files: string[]; rules?: Record<string, unknown> };
type EslintConfig = { overrides?: Override[] };

const isGlob = (pattern: string) => /[*?{[]/.test(pattern);
const layerOf = (file: string) => file.split("/")[0];
const edge = (file: string, source: string) => `${file} -> ${source}`;
const zoneSource = (zone: Zone) => zone.from.replace(/^\.\//, "");

const layerGlobs = (layer: string) => LINTED_EXTENSIONS.map((extension) => `${layer}/**/*.${extension}`);

function isLayerSource(file: string) {
  return (
    isModuleSource(file) && LINTED_EXTENSIONS.some((extension) => file.endsWith(`.${extension}`)) && !isTestFile(file)
  );
}

function isUnlintedSource(file: string) {
  return isModuleSource(file) && !isTestFile(file) && !isLayerSource(file);
}

function layerModules(layer: string): string[] {
  return walkFiles(join(REPO_ROOT, layer), isModuleSource)
    .map((path) => relative(REPO_ROOT, path).split(sep).join("/"))
    .sort();
}

function layerFiles(layer: string): string[] {
  return layerModules(layer).filter(isLayerSource);
}

function targetOf(graph: ModuleGraph, file: string, specifier: string): string | undefined {
  const resolved = graph.resolve(file, specifier);
  if (resolved) return resolved;
  if (specifier.startsWith("@/")) return specifier.slice(2);
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
  return graph.exists(specifier) ? specifier : undefined;
}

function isReadable(layer: string, target: string): boolean {
  const source = layerOf(target);
  return (READABLE_FOLDERS[layer]?.[source] ?? []).some((folder) =>
    target.startsWith(`${posix.join(source, folder)}/`),
  );
}

function layerEdges(graph: ModuleGraph, filesOf: (layer: string) => readonly string[]): Set<string> {
  const edges = new Set<string>();
  for (const [layer, forbidden] of Object.entries(FORBIDDEN_SOURCES))
    for (const file of filesOf(layer))
      for (const { specifier } of moduleReferences(graph.source(file))) {
        const target = targetOf(graph, file, specifier);
        if (!target || !forbidden.includes(layerOf(target)) || isReadable(layer, target)) continue;
        if (!COMPOSITION_ROOTS[file]?.includes(layerOf(target))) edges.add(edge(file, layerOf(target)));
      }
  return edges;
}

const currentEdges = () => layerEdges(repositoryGraph(), layerFiles);

function ruleSetting(override: Override): RuleSetting | undefined {
  return override.rules?.[RULE] as RuleSetting | undefined;
}

function zonesOf(setting: RuleSetting): Zone[] {
  return setting === "off" ? [] : setting[1].zones;
}

function isCompositionRootOverride(override: Override): boolean {
  return override.files.every((file) => file in COMPOSITION_ROOTS);
}

function listOverrides(config: EslintConfig): Override[] {
  return (config.overrides ?? []).filter(
    (override) =>
      ruleSetting(override) !== undefined && !override.files.some(isGlob) && !isCompositionRootOverride(override),
  );
}

function listedEdges(config: EslintConfig): Set<string> {
  const edges = new Set<string>();
  for (const override of listOverrides(config)) {
    const enforced = new Set(zonesOf(ruleSetting(override)!).map(zoneSource));
    for (const file of override.files)
      for (const source of FORBIDDEN_SOURCES[layerOf(file)] ?? [])
        if (!enforced.has(source)) edges.add(edge(file, source));
  }
  return edges;
}

function hasLayerRule(config: EslintConfig): boolean {
  return (config.overrides ?? []).some((override) => ruleSetting(override) && override.files.some(isGlob));
}

function readConfig(text: string): EslintConfig {
  return JSON.parse(text) as EslintConfig;
}

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function mergeBaseConfig(): EslintConfig {
  const base = git("merge-base", "HEAD", "origin/main");
  return readConfig(git("show", `${base}:${ESLINT_CONFIG}`));
}

const config = readConfig(readFileSync(join(REPO_ROOT, ESLINT_CONFIG), "utf8"));

describe("dependency direction resolves modules like TypeScript", () => {
  const edgesOf = (files: Record<string, string>) =>
    [
      ...layerEdges(fixtureGraph(files), (layer) =>
        Object.keys(files).filter((file) => layerOf(file) === layer && isLayerSource(file)),
      ),
    ].sort();

  it("checks the files ESLint lints and flags the layer's JavaScript modules, which it does not lint", () => {
    const files = {
      "features/records/engine.ts": "export const engine = 1;\n",
      "app/page.tsx": "export const page = 1;\n",
      "core/bridge.js": 'export { engine } from "../features/records/engine";\n',
      "core/engine.ts": 'export { engine } from "./bridge";\n',
      "components/ui/loader.mjs": 'export { page } from "@/app/page";\n',
      "components/ui/required.cjs": 'module.exports = require("@/app/page");\n',
      "components/ui/view.jsx": 'export { page } from "app/page";\nexport const View = () => <div />;\n',
      "components/ui/view.test.jsx": 'export { page } from "app/page";\n',
      "components/ui/page-link.tsx": 'export { page } from "app/page";\n',
      "components/ui/page-link.test.tsx": 'export { page } from "app/page";\n',
    };
    expect(edgesOf(files)).toEqual(["components/ui/page-link.tsx -> app"]);
    expect(Object.keys(files).filter(isUnlintedSource)).toEqual([
      "core/bridge.js",
      "components/ui/loader.mjs",
      "components/ui/required.cjs",
      "components/ui/view.jsx",
    ]);
  });

  it("finds upward imports through the alias, baseUrl, relative paths, dynamic import, require and type imports", () => {
    expect(
      edgesOf({
        "features/records/engine.ts": "export const engine = 1;\n",
        "ee/messaging/provider.ts": "export const provider = 1;\n",
        "components/ui/button.tsx": "export const Button = 1;\n",
        "app/globals.css": "",
        "core/base-url.ts": 'export { engine } from "features/records/engine";\n',
        "core/alias.ts": "import { provider } from '@/ee/messaging/provider';\nprovider;\n",
        "core/relative.ts": 'export * from "../components/ui/button";\n',
        "core/dynamic.ts": 'export const load = () => import("app/globals.css");\n',
        "core/required.ts": 'export const engine = require("@/features/records/engine");\n',
        "core/typed.ts": 'export type Engine = import("ee/messaging/provider").Provider;\n',
        "components/ui/styles.ts": 'import "@/app/globals.css";\n',
        "features/records/allowed.ts": 'export { provider } from "ee/messaging/provider";\n',
      }),
    ).toEqual([
      "components/ui/styles.ts -> app",
      "core/alias.ts -> ee",
      "core/base-url.ts -> features",
      "core/dynamic.ts -> app",
      "core/relative.ts -> components",
      "core/required.ts -> features",
      "core/typed.ts -> ee",
    ]);
  });

  it("lets the composition root reach features and ee only", () => {
    const [root] = Object.keys(COMPOSITION_ROOTS);
    expect(
      edgesOf({
        "features/records/engine.ts": "export const engine = 1;\n",
        "app/page.tsx": "export const page = 1;\n",
        [root]: 'export { engine } from "features/records/engine";\nexport { page } from "app/page";\n',
      }),
    ).toEqual([`${root} -> app`]);
  });

  it("lets features and ee read the mail templates and no other folder of the components", () => {
    expect(
      edgesOf({
        "components/emails/invite.tsx": "export const Invite = 1;\n",
        "components/emails-preview/invite.tsx": "export const Invite = 1;\n",
        "components/ui/button.tsx": "export const Button = 1;\n",
        "features/company/invite.ts": 'export { Invite } from "@/components/emails/invite";\n',
        "features/company/preview.ts": 'export { Invite } from "@/components/emails-preview/invite";\n',
        "features/company/button.ts": 'export { Button } from "@/components/ui/button";\n',
        "ee/calendar/booking.ts": 'export { Invite } from "../../components/emails/invite";\n',
        "workflows/invite.ts": 'export { Invite } from "@/components/emails/invite";\n',
        "core/invite.ts": 'export { Invite } from "@/components/emails/invite";\n',
      }),
    ).toEqual([
      "core/invite.ts -> components",
      "features/company/button.ts -> components",
      "features/company/preview.ts -> components",
      "workflows/invite.ts -> components",
    ]);
  });
});

describe("dependency direction", () => {
  it("enforces every forbidden edge per layer in ESLint, outside tests", () => {
    for (const [layer, forbidden] of Object.entries(FORBIDDEN_SOURCES)) {
      const [glob] = layerGlobs(layer);
      const override = (config.overrides ?? []).find(
        (candidate) => ruleSetting(candidate) && candidate.files.includes(glob),
      );
      expect(override, `${ESLINT_CONFIG} has no ${RULE} override for ${layer}/`).toBeDefined();
      expect(override!.files).toEqual(layerGlobs(layer));
      expect(override!.excludedFiles).toEqual(TEST_FILE_GLOBS);
      const zones = zonesOf(ruleSetting(override!)!);
      expect(zones.map(zoneSource)).toEqual([...forbidden]);
      expect(zones.every((zone) => zone.target === `./${layer}`)).toBe(true);
      expect(zones.map((zone) => zone.except)).toEqual(forbidden.map((source) => READABLE_FOLDERS[layer]?.[source]));
    }
  });

  it("keeps the layers free of JavaScript modules, which ESLint does not lint", () => {
    const unlinted = Object.keys(FORBIDDEN_SOURCES).flatMap((layer) => layerModules(layer).filter(isUnlintedSource));
    expect(unlinted, `write these modules in TypeScript (${LINTED_EXTENSIONS.join(", ")})`).toEqual([]);
  });

  it("keeps the server actions in app, from where the root store hands them to a lower layer", () => {
    const isServerAction = (file: string) => hasDirective(file, "use server");
    const below = Object.keys(FORBIDDEN_SOURCES).flatMap((layer) => layerModules(layer).filter(isServerAction));
    expect(isServerAction("app/actions.ts")).toBe(true);
    expect(below, "move the actions beside the page and hand them over in app/stores/root.store.ts").toEqual([]);
  });

  it("names each composition root once and lets it reach only the layers it puts together", () => {
    const roots = (config.overrides ?? []).filter(
      (override) => ruleSetting(override) !== undefined && isCompositionRootOverride(override),
    );
    expect(roots.flatMap((override) => override.files).sort()).toEqual(Object.keys(COMPOSITION_ROOTS).sort());
    for (const override of roots) {
      const enforced = zonesOf(ruleSetting(override)!).map(zoneSource);
      for (const file of override.files) {
        expect(existsSync(join(REPO_ROOT, file)), `${file} no longer exists`).toBe(true);
        expect(enforced, file).toEqual(
          FORBIDDEN_SOURCES[layerOf(file)].filter((source) => !COMPOSITION_ROOTS[file].includes(source)),
        );
      }
    }
  });

  it("lists each listed file once, under its own layer, and only files that exist", () => {
    const files = listOverrides(config).flatMap((override) => override.files);
    expect(files.filter((file, index) => files.indexOf(file) !== index)).toEqual([]);
    expect(files.filter((file) => !(layerOf(file) in FORBIDDEN_SOURCES))).toEqual([]);
    expect(files.filter((file) => !existsSync(join(REPO_ROOT, file)))).toEqual([]);
    for (const override of listOverrides(config)) {
      const layers = new Set(override.files.map(layerOf));
      expect(layers.size, `one listing override mixes layers: ${override.files.join(", ")}`).toBe(1);
      const [layer] = layers;
      for (const zone of zonesOf(ruleSetting(override)!)) {
        expect(FORBIDDEN_SOURCES[layer]).toContain(zoneSource(zone));
        expect(zone.target).toBe(`./${layer}`);
        expect(zone.except).toEqual(READABLE_FOLDERS[layer]?.[zoneSource(zone)]);
      }
    }
  });

  it(
    "finds no upward import outside the list and no listed import that is gone",
    () => {
      const current = currentEdges();
      const listed = listedEdges(config);
      const unlisted = [...current].filter((entry) => !listed.has(entry)).sort();
      const stale = [...listed].filter((entry) => !current.has(entry)).sort();
      expect(
        unlisted,
        "move the import to its own layer or inject it; the list in .eslintrc.json only shrinks",
      ).toEqual([]);
      expect(stale, "remove these entries from the list in .eslintrc.json").toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("adds no entry to the list that the merge base with origin/main does not have", () => {
    const base = mergeBaseConfig();
    if (!hasLayerRule(base)) return;
    const before = listedEdges(base);
    const added = [...listedEdges(config)].filter((entry) => !before.has(entry)).sort();
    expect(added, "the list in .eslintrc.json may only shrink").toEqual([]);
  });
});
