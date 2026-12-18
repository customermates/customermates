import { describe, expect, it } from "vitest";

import { relative } from "node:path";

import { type ModuleGraph, fixtureGraph, repositoryGraph, runtimeSpecifiers } from "./module-graph";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText, walkFiles } from "./walk";

const TEST_FILE = /\.test\.tsx?$/;
const DATABASE_TEST_FILE = /\.database\.test\.tsx?$/;
const DATABASE_GATE = "tests/helpers/database-test.ts";

const NOT_DATABASE_SUITES = new Set(["tests/helpers/__tests__/database-test.test.ts"]);

function readsDatabaseGate(graph: ModuleGraph, file: string): boolean {
  return runtimeSpecifiers(graph.source(file)).some(
    (specifier) => specifier.includes("database-test") && graph.resolve(file, specifier) === DATABASE_GATE,
  );
}

describe("database test suffix resolves the gate import from the syntax tree", () => {
  it("counts relative, single-quoted and side-effect imports and ignores comments and type-only imports", () => {
    const files = {
      [DATABASE_GATE]: "export const describeDatabase = describe;\nexport type DatabaseUrl = string;\n",
      "tests/helpers/database-test-fixtures.ts": "export const fixtures = [];\n",
      "features/a/__tests__/alias.test.ts": 'import { describeDatabase } from "@/tests/helpers/database-test";\n',
      "features/a/__tests__/relative.test.ts":
        "import { describeDatabase } from '../../../tests/helpers/database-test';\n",
      "tests/e2e/base-url.test.ts": 'import "tests/helpers/database-test";\n',
      "features/a/__tests__/comment.test.ts": '// import { describeDatabase } from "@/tests/helpers/database-test";\n',
      "features/a/__tests__/type-only.test.ts": 'import type { DatabaseUrl } from "@/tests/helpers/database-test";\n',
      "features/a/__tests__/neighbour.test.ts": 'import { fixtures } from "@/tests/helpers/database-test-fixtures";\n',
    };
    const graph = fixtureGraph(files);
    expect(Object.keys(files).filter((file) => TEST_FILE.test(file) && readsDatabaseGate(graph, file))).toEqual([
      "features/a/__tests__/alias.test.ts",
      "features/a/__tests__/relative.test.ts",
      "tests/e2e/base-url.test.ts",
    ]);
  });
});

describe("database test suffix", () => {
  it(
    "a test file reads the local test database if and only if its name ends in .database.test.ts",
    () => {
      const graph = repositoryGraph();
      const files = walkFiles(REPO_ROOT, (path) => TEST_FILE.test(path))
        .map((path) => relative(REPO_ROOT, path).split("\\").join("/"))
        .filter((path) => !path.startsWith("tests/e2e/live/") && !NOT_DATABASE_SUITES.has(path));

      const gated = new Set(
        files.filter(
          (path) => readSourceText(`${REPO_ROOT}/${path}`).includes("database-test") && readsDatabaseGate(graph, path),
        ),
      );
      const named = new Set(files.filter((path) => DATABASE_TEST_FILE.test(path)));

      expect(
        [...gated].filter((path) => !named.has(path)),
        "gated on the test database but not named .database.test.ts",
      ).toEqual([]);
      expect(
        [...named].filter((path) => !gated.has(path)),
        "named .database.test.ts but not gated on the test database",
      ).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
