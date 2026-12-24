import { describe, expect, it } from "vitest";

import { fixtureGraph, referencesTo, repositoryGraph, targetOf } from "./module-graph";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, readSourceText, repoFiles } from "./walk";

import { COLLECTION_LOADERS } from "@/core/fumadocs/collections";

const BODY_SOURCES = "core/fumadocs/body-sources/";
const COMPILED_COLLECTIONS = /^(?:@\/\.source|fumadocs-mdx:collections)\/(?:bodies\/|server$)/u;

const BODY_SOURCE_CONSUMERS: Record<string, string[]> = {
  "core/fumadocs/body-sources/about.ts": ["app/[locale]/(static)/about/page.tsx"],
  "core/fumadocs/body-sources/api-docs.ts": ["app/[locale]/(static)/docs/openapi/[slug]/page.tsx"],
  "core/fumadocs/body-sources/blog-posts.ts": ["app/[locale]/(static)/blog/[slug]/page.tsx"],
  "core/fumadocs/body-sources/compare-pages.ts": ["app/[locale]/(static)/compare/[competitor]/page.tsx"],
  "core/fumadocs/body-sources/docs.ts": [
    "app/[locale]/(static)/docs/[slug]/page.tsx",
    "app/[locale]/(static)/docs/page.tsx",
  ],
  "core/fumadocs/body-sources/feature-pages.ts": ["app/[locale]/(static)/features/[slug]/page.tsx"],
  "core/fumadocs/body-sources/for-pages.ts": ["app/[locale]/(static)/for/[industry]/page.tsx"],
  "core/fumadocs/body-sources/legal.ts": ["app/[locale]/(static)/components/legal-mdx-page.tsx"],
};

const files = repoFiles([...UI_DIRECTORIES, "core", "i18n", "hooks", "scripts"], /\.(?:ts|tsx|mjs)$/u).filter(
  (file) => !isTestPath(file) && !file.startsWith(BODY_SOURCES),
);

function bodySourceConsumers(sources: readonly string[], graph = repositoryGraph()): Record<string, string[]> {
  const consumers: Record<string, string[]> = {};
  for (const { file, specifier } of referencesTo(/\bbody-sources\//u, sources, graph)) {
    const target = targetOf(graph, file, specifier);
    if (target?.startsWith(BODY_SOURCES)) consumers[target] = [...(consumers[target] ?? []), file].sort();
  }
  return consumers;
}

function compiledCollectionImports(sources: readonly string[], graph = repositoryGraph()): string[] {
  return referencesTo(COMPILED_COLLECTIONS, sources, graph).map(
    ({ file, specifier }) => `${file} imports ${specifier}`,
  );
}

describe("content source function size", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("keeps compiled MDX out of every module except the page that renders that collection's body", () => {
    expect(bodySourceConsumers(files)).toEqual(BODY_SOURCE_CONSUMERS);
  });

  it("imports the generated compiled collections only from their body source module", () => {
    expect(compiledCollectionImports(files)).toEqual([]);
  });

  it("sees an import by a relative address and one that is only for a type", () => {
    const sources = {
      "core/fumadocs/body-sources/about.ts": "export const aboutBodySource = 1;\n",
      "core/fumadocs/routes.ts": 'import { aboutBodySource } from "./body-sources/about";\n',
      "core/fumadocs/types.ts": 'import type { about } from "@/.source/bodies/about";\n',
      "app/later.ts": 'const { server } = await import("fumadocs-mdx:collections/server");\n',
    };
    const graph = fixtureGraph(sources);

    expect(bodySourceConsumers(Object.keys(sources), graph)).toEqual({
      "core/fumadocs/body-sources/about.ts": ["core/fumadocs/routes.ts"],
    });
    expect(compiledCollectionImports(Object.keys(sources), graph)).toEqual([
      "core/fumadocs/types.ts imports @/.source/bodies/about",
      "app/later.ts imports fumadocs-mdx:collections/server",
    ]);
  });

  it("gives every body source module exactly the generated collection of its name", () => {
    for (const file of Object.keys(BODY_SOURCE_CONSUMERS)) {
      const imported = referencesTo(COMPILED_COLLECTIONS, [file]).map(({ specifier }) => specifier.split("/").at(-1));

      expect(imported, file).toHaveLength(1);
      expect(Object.keys(COLLECTION_LOADERS)).toContain(imported[0]);
      expect(readSourceText(file)).toContain(`export const ${imported[0]}BodySource`);
    }
  });

  it("defines one loader per collection of the content config, and a head source for each", () => {
    const config = readSourceText("core/fumadocs/source.config.ts");
    const collections = [...config.matchAll(/^export const (\w+) = defineCollections\(/gmu)].map((match) => match[1]);
    const sourceModule = readSourceText("core/fumadocs/source.ts");

    expect(Object.keys(COLLECTION_LOADERS).sort()).toEqual([...collections].sort());
    for (const name of collections) expect(sourceModule).toContain(`headLoader("${name}", ${name})`);
  });
});
