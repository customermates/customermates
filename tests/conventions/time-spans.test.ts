import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as typescriptParser from "@typescript-eslint/parser";
import { ESLint, Linter } from "eslint";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText } from "./walk";

const RULE = "no-restricted-syntax";
const USUAL_MINUTES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 45, 60, 90, 120, 240, 360, 720, 1440, 2880, 10_080];
const CONSTANTS = "core/utils/date.ts";
const SIGN_IN = "the sign-in takes the constants in a commit of its own";
const BY_HAND: Record<string, string> = {
  "**/__tests__/**": "a test writes down the number it expects",
  [CONSTANTS]: "the constants themselves",
  "features/auth/auth.service.ts": SIGN_IN,
  "features/auth/email-code.ts": SIGN_IN,
  "features/auth/email-verification-grace.ts": SIGN_IN,
  "features/auth/magic-link-limit.ts": SIGN_IN,
  "features/auth/sign-in-attempt-limit.ts": SIGN_IN,
  "packages/runner/**": "a package of its own, it cannot import from the app",
  "playwright.config.ts": "read before the paths of the app are known",
};

type SyntaxRules = { [RULE]: ["error", ...{ message: string; selector: string }[]] };
type LintSettings = { rules: SyntaxRules; overrides: { files: string[] }[] };

const { rules, overrides } = JSON.parse(readFileSync(join(REPO_ROOT, ".eslintrc.json"), "utf8")) as LintSettings;

const linter = new Linter();
linter.defineParser("typescript", typescriptParser as Linter.Parser);

function isRefused(code: string, { [RULE]: rule }: SyntaxRules = rules): boolean {
  const messages = linter.verify(code, { parser: "typescript", rules: { [RULE]: rule } });
  if (messages.some(({ fatal }) => fatal)) throw new Error(`The example cannot be read: ${code}`);
  return messages.length > 0;
}

describe("minutes, hours and days in milliseconds", () => {
  it("are refused as a product or a quotient in any order", () => {
    const examples = [
      "const day = 24 * 60 * 60 * 1000;",
      "const day = 1000 * 60 * 60 * 24;",
      "const day = 60 * 60 * 24 * 1000;",
      "const week = 60 * 60 * 24 * 7 * 1000;",
      "const day = 24 * 3600 * 1000;",
      "const hour = 1000 * 3_600;",
      "const day = 86_400 * 1000;",
      "const span = 60 * minutes * 1000;",
      "const span = minutes * 1000 * 60;",
      "const span = 5 * 60_000;",
      "const minutes = elapsed / 1000 / 60;",
      "const minutes = elapsed / 60 / 1000;",
      "const minutes = elapsed / (1000 * 60);",
      "const minutes = elapsed / 60000;",
      "const rest = elapsed % 60_000;",
    ];

    expect(examples.filter((code) => !isRefused(code))).toEqual([]);
  });

  it("are refused as one number where the place says that it is a span of time", () => {
    const spans = USUAL_MINUTES.map((minutes) => minutes * 60_000).flatMap((span) => [
      `const RETRY_MS = ${span};`,
      `const RETRY_MS = ${span.toLocaleString("en-US").replaceAll(",", "_")};`,
    ]);
    const examples = [
      "const LIMIT_MS = BUDGET_MS + 300_000;",
      "const waitMs = options.waitMs ?? 600_000;",
      "const options = { maxWait: 60000, timeout: MINUTE_MS };",
      "const options = { maxWait: MINUTE_MS, timeout: 600000 };",
      "const options = { idleTimeout: 60_000 };",
      "const timeout = 120_000;",
      "const options = { timeoutMs: slow ? 180_000 : MINUTE_MS };",
      "function wait(timeoutMs = 120_000) {}",
      "class Cache { private readonly ttlMs = 300_000; }",
      "cache.ttlMs = 300_000;",
      "if (elapsedMs > 300_000) stop();",
      "const since = Date.now() - 900_000;",
      "const until = new Date(now.getTime() + 300_000);",
      "setTimeout(run, 60_000);",
      "const signal = AbortSignal.timeout(300_000);",
      "const limiter = new TokenBucketRateLimiter(30, 600_000);",
      "const week = 604800000;",
      "const month = 2_592_000_000;",
    ];

    expect([...spans, ...examples].filter((code) => !isRefused(code))).toEqual([]);
  });

  it("are not confused with seconds, characters, amounts and other numbers", () => {
    const examples = [
      "const RETRY_MS = 5 * MINUTE_MS;",
      "const RETRY_MS = 90_000;",
      "const RETRY_MS = 100_000;",
      "const DAY_SECONDS = 24 * 60 * 60;",
      "const options = { maxAge: 86_400 };",
      "const wait = seconds * 1000;",
      "const wait = (60 + seconds) * 1000;",
      "const wait = Math.min(seconds, 60) * 1000;",
      "const frame = 1000 / 60;",
      "const perSecond = (perMinute / 60) * 1000;",
      "const PAGE_MAX_CHARACTERS = 60_000;",
      "const MAX_ITEMS = 60_000;",
      "const WORST_CASE_MICROCENTS = 1_200_000;",
      "const deal = { amount: 7_200_000 };",
      "const tooLong = sql.length > 1_500_000;",
      "const limiter = new TokenBucketRateLimiter(60_000, MINUTE_MS);",
    ];

    expect(examples.filter((code) => isRefused(code))).toEqual([]);
  });

  it("are written by hand only in the places named here, and a file that no longer does leaves the list", () => {
    const places = Object.keys(BY_HAND);
    const files = places.filter((place) => !place.includes("*"));

    expect(overrides.find((override) => override.files.includes(CONSTANTS))?.files).toEqual(places);
    expect(files.filter((file) => !isRefused(readSourceText(file)))).toEqual([]);
  });

  it(
    "may be written by hand in the file they come from, in a test and where that file cannot be imported",
    async () => {
      const eslint = new ESLint({ cwd: REPO_ROOT });
      const isRefusedIn = async (file: string) => {
        if (await eslint.isPathIgnored(file)) return false;
        const config = (await eslint.calculateConfigForFile(file)) as { rules: SyntaxRules };
        return isRefused("const RETRY_MS = 60_000;", config.rules);
      };

      expect(await isRefusedIn("features/calendar/calendar.ts")).toBe(true);
      expect(await isRefusedIn("prisma/seed.ts")).toBe(true);
      expect(await isRefusedIn("core/utils/date.ts")).toBe(false);
      expect(await isRefusedIn("features/calendar/__tests__/calendar.test.ts")).toBe(false);
      expect(await isRefusedIn("tests/e2e/calendar.spec.ts")).toBe(false);
      expect(await isRefusedIn("playwright.config.ts")).toBe(false);
      expect(await isRefusedIn("packages/runner/src/options.ts")).toBe(false);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
