import { describe, expect, it } from "vitest";

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TARGETS } from "../../scripts/verify/lib/e2e-results.mjs";
import { E2E_DIRECTORY, e2eSpecFiles } from "../../scripts/verify/lib/e2e-specs.mjs";

describe("e2e durations", () => {
  it("weights every spec file on exactly the browser targets the runner knows", () => {
    const specs = e2eSpecFiles();
    const { targets } = JSON.parse(readFileSync(join(E2E_DIRECTORY, "durations.json"), "utf8")) as {
      targets: Record<string, Record<string, number>>;
    };

    expect(Object.keys(targets).sort()).toEqual([...TARGETS].sort());
    const missing = Object.entries(targets).flatMap(([target, files]) =>
      specs.filter((spec) => !(spec in files)).map((spec) => `${target}: ${spec}`),
    );
    expect(missing).toEqual([]);
  });

  it("finds nested spec files under the name Playwright reports them by", () => {
    const directory = mkdtempSync(join(tmpdir(), "e2e-specs-"));
    try {
      mkdirSync(join(directory, "records", "import"), { recursive: true });
      for (const file of ["b.spec.ts", "a.spec.ts", "helpers.ts", "records/import/csv.spec.ts"])
        writeFileSync(join(directory, file), "");

      expect(e2eSpecFiles(directory)).toEqual(["a.spec.ts", "b.spec.ts", "records/import/csv.spec.ts"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
