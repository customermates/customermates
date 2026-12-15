import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, parseSource, readSourceText, walkFiles } from "./walk";

const RULE = "import/no-restricted-paths";
const ESLINT_CONFIG = ".eslintrc.json";
const TEST_FILE_GLOBS = ["**/__tests__/**", "**/*.test.ts", "**/*.test.tsx"];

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
};

type Zone = { from: string; target: string; message?: string };
type RuleSetting = "off" | ["error", { zones: Zone[] }];
type Override = { excludedFiles?: string[]; files: string[]; rules?: Record<string, unknown> };
type EslintConfig = { overrides?: Override[] };

const isGlob = (pattern: string) => /[*?{[]/.test(pattern);
const layerOf = (file: string) => file.split("/")[0];
const edge = (file: string, source: string) => `${file} -> ${source}`;
const zoneSource = (zone: Zone) => zone.from.replace(/^\.\//, "");

function isTestFile(file: string) {
  return file.split("/").includes("__tests__") || /\.test\.tsx?$/.test(file);
}

function layerFiles(layer: string): string[] {
  return walkFiles(join(REPO_ROOT, layer), (path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
    .map((path) => relative(REPO_ROOT, path).split(sep).join("/"))
    .filter((file) => !isTestFile(file))
    .sort();
}

function moduleSpecifiers(file: string): string[] {
  const source = parseSource(file, readSourceText(join(REPO_ROOT, file)));
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    )
      found.push(node.moduleSpecifier.text);
    else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    )
      found.push(node.arguments[0].text);
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    )
      found.push(node.argument.literal.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function topLevelOf(file: string, specifier: string): string | undefined {
  if (specifier.startsWith("@/")) return specifier.slice(2).split("/")[0];
  if (!specifier.startsWith(".")) return undefined;
  const target = relative(REPO_ROOT, resolve(REPO_ROOT, dirname(file), specifier));
  return target.startsWith("..") ? undefined : target.split(sep)[0];
}

function currentEdges(): Set<string> {
  const edges = new Set<string>();
  for (const [layer, forbidden] of Object.entries(FORBIDDEN_SOURCES))
    for (const file of layerFiles(layer))
      for (const specifier of moduleSpecifiers(file)) {
        const source = topLevelOf(file, specifier);
        if (source && forbidden.includes(source) && !COMPOSITION_ROOTS[file]?.includes(source))
          edges.add(edge(file, source));
      }
  return edges;
}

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

describe("dependency direction", () => {
  it("enforces every forbidden edge per layer in ESLint, outside tests", () => {
    for (const [layer, forbidden] of Object.entries(FORBIDDEN_SOURCES)) {
      const override = (config.overrides ?? []).find(
        (candidate) => ruleSetting(candidate) && candidate.files.includes(`${layer}/**/*.ts`),
      );
      expect(override, `${ESLINT_CONFIG} has no ${RULE} override for ${layer}/`).toBeDefined();
      expect(override!.files).toEqual([`${layer}/**/*.ts`, `${layer}/**/*.tsx`]);
      expect(override!.excludedFiles).toEqual(TEST_FILE_GLOBS);
      const zones = zonesOf(ruleSetting(override!)!);
      expect(zones.map(zoneSource)).toEqual([...forbidden]);
      expect(zones.every((zone) => zone.target === `./${layer}`)).toBe(true);
    }
  });

  it("names the composition root once and lets it reach only features and ee", () => {
    const roots = (config.overrides ?? []).filter(
      (override) => ruleSetting(override) !== undefined && isCompositionRootOverride(override),
    );
    expect(roots).toHaveLength(1);
    expect([...roots[0].files].sort()).toEqual(Object.keys(COMPOSITION_ROOTS).sort());
    for (const [file, permitted] of Object.entries(COMPOSITION_ROOTS)) {
      expect(existsSync(join(REPO_ROOT, file)), `${file} no longer exists`).toBe(true);
      const enforced = zonesOf(ruleSetting(roots[0])!).map(zoneSource);
      expect(enforced).toEqual(FORBIDDEN_SOURCES[layerOf(file)].filter((source) => !permitted.includes(source)));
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
