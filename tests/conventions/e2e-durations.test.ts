import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { REPO_ROOT } from "./walk";

const E2E_DIRECTORY = join(REPO_ROOT, "tests", "e2e");

describe("e2e durations", () => {
  it("lists every spec file on every browser target", () => {
    const specs = readdirSync(E2E_DIRECTORY).filter((name) => name.endsWith(".spec.ts"));
    const { targets } = JSON.parse(readFileSync(join(E2E_DIRECTORY, "durations.json"), "utf8")) as {
      targets: Record<string, Record<string, number>>;
    };

    expect(Object.keys(targets).length).toBeGreaterThan(0);
    const missing = Object.entries(targets).flatMap(([target, files]) =>
      specs.filter((spec) => !(spec in files)).map((spec) => `${target}: ${spec}`),
    );
    expect(missing).toEqual([]);
  });
});
