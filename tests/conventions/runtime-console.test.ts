import { describe, expect, it } from "vitest";

import { consoleCalls } from "./rules/console-calls";
import { REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

const ALLOWED_CALLS = new Map<string, string[]>([
  ["features/email/email.service.ts", ["log"]],
  ["features/event/event.service.ts", ["log"]],

  ["core/utils/audit-log.ts", ["info"]],
  ["instrumentation.ts", ["error"]],
  ["workflows/capture-failure.ts", ["error", "error", "warn", "error"]],
]);

function excluded(file: string): boolean {
  return (
    file.startsWith("tests/") ||
    file.startsWith("scripts/") ||
    file.startsWith("ee/scripts/") ||
    file === "next-env.d.ts" ||
    file === "prisma/seed.ts" ||
    file.includes("/__tests__/") ||
    /\.(spec|test)\.tsx?$/.test(file)
  );
}

const runtimeFiles = () => repoFiles(["."], /\.tsx?$/).filter((file) => !excluded(file));

describe("runtime console boundary", () => {
  it("keeps console calls inside the approved runtime boundaries", () => {
    const mismatches: string[] = [];
    const seen = new Set<string>();

    for (const file of runtimeFiles()) {
      const calls = consoleCalls(file);
      const expected = ALLOWED_CALLS.get(file) ?? [];
      if (calls.length === 0 && expected.length === 0) continue;
      seen.add(file);

      const methods = calls.map((call) => call.method);
      if (methods.join(",") === expected.join(",")) continue;
      mismatches.push(
        `${file}: expected [${expected.join(", ")}], found [${calls.map((call) => `${call.method}:${call.line}`).join(", ")}]`,
      );
    }

    for (const file of ALLOWED_CALLS.keys()) {
      if (!seen.has(file)) mismatches.push(`${file}: expected an explicit console-call boundary, found none`);
    }

    expect(mismatches, mismatches.join("\n")).toEqual([]);
  }, REPO_SCAN_TIMEOUT_MS);
});
