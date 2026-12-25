import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { TEMPLATE_BUNDLES_DIRECTORY } from "@/features/templates/template-bundle-loader";
import { TEMPLATE_SLUGS } from "@/core/templates/template-slugs";
import { RAW_DOCS_MANIFEST_PATH } from "@/features/mcp-tools/raw-docs-manifest";

import { fixtureGraph, referencesTo, repositoryGraph } from "./module-graph";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

// The template bundles (3.5 MB) and the raw docs manifest (7.8 MB) are read from disk at run time. As JSON modules they
// were emitted once per server layer and chunk group (the manifest six times) and, with the branch's other growth,
// held the production build above Vercel's heap. Reading them costs the build nothing, so the routes have to keep the
// files (output file tracing) and the Docker runner has to copy them.

const picomatch = createRequire(import.meta.url)("next/dist/compiled/picomatch") as (
  glob: string,
  options: { contains?: boolean; dot?: boolean },
) => (path: string) => boolean;

const DATA_FILE = /(?:^|\/)bundles\/(?!index\.json$)|raw-docs-manifest\.json$/u;

function dataFileImports(files: readonly string[], graph = repositoryGraph()): string[] {
  return referencesTo(DATA_FILE, files, graph).map(
    ({ file, line, specifier }) => `${file}:${line} imports ${specifier}`,
  );
}

function catchAllTracingIncludes(): string[] {
  const config = readFileSync(join(REPO_ROOT, "next.config.ts"), "utf8");
  const match = /outputFileTracingIncludes:\s*\{[^]*?"\/\*\*":\s*\[([^\]]*)\]/u.exec(config);
  return [...(match?.[1] ?? "").matchAll(/"([^"]+)"/gu)].map((entry) => entry[1].replace(/^\.\//u, ""));
}

describe("runtime data files", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("keeps the template bundles and the raw docs manifest out of the webpack graph", () => {
    const files = repoFiles([...UI_DIRECTORIES, "core", "i18n", "hooks"], /\.(?:ts|tsx|mjs)$/u);

    expect(dataFileImports(files.filter((file) => !isTestPath(file)))).toEqual([]);
  });

  it("reports one bundle, all of them at once and the manifest, and lets the list of bundles pass", () => {
    const sources = {
      "core/all.ts": "const load = (slug: string) => import(`@/core/templates/bundles/${slug}.json`);\n",
      "core/list.ts": 'import index from "./templates/bundles/index.json";\n',
      "core/manifest.ts": 'export { default } from "@/generated/raw-docs-manifest.json";\n',
      "core/one.ts": 'import bundle from "./templates/bundles/agency.json";\n',
    };

    expect(dataFileImports(Object.keys(sources), fixtureGraph(sources))).toEqual([
      "core/all.ts:1 imports @/core/templates/bundles/${slug}.json",
      "core/manifest.ts:1 imports @/generated/raw-docs-manifest.json",
      "core/one.ts:1 imports ./templates/bundles/agency.json",
    ]);
  });

  it("traces every bundle and the manifest into every route", () => {
    const globs = catchAllTracingIncludes();
    const traced = (path: string) => globs.some((glob) => picomatch(glob, { dot: true })(path));
    const bundles = readdirSync(join(REPO_ROOT, TEMPLATE_BUNDLES_DIRECTORY)).filter((name) => name.endsWith(".json"));

    expect(globs.length).toBeGreaterThan(0);
    for (const slug of TEMPLATE_SLUGS) expect(bundles, slug).toContain(`${slug}.json`);
    for (const name of bundles) expect(traced(`${TEMPLATE_BUNDLES_DIRECTORY}/${name}`), name).toBe(true);
    expect(traced(RAW_DOCS_MANIFEST_PATH)).toBe(true);
    expect(picomatch("/**", { dot: true, contains: true })("/[locale]/templates/[slug]")).toBe(true);
  });

  it("copies the bundles into the Docker runner, which already copies generated/", () => {
    const dockerfile = readFileSync(join(REPO_ROOT, "Dockerfile"), "utf8");
    const runner = dockerfile.slice(dockerfile.indexOf("FROM base AS runner"));

    expect(runner).toContain(`COPY --from=builder /app/${TEMPLATE_BUNDLES_DIRECTORY} ./${TEMPLATE_BUNDLES_DIRECTORY}`);
    expect(runner).toContain("COPY --from=builder /app/generated ./generated");
    expect(RAW_DOCS_MANIFEST_PATH.startsWith("generated/")).toBe(true);
  });
});
