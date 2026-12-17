import { readdirSync } from "node:fs";
import { resolve } from "node:path";

import { REPO_ROOT } from "./process.mjs";

export const E2E_DIRECTORY = resolve(REPO_ROOT, "tests/e2e");

/**
 * Every Playwright spec file, as Playwright names it in its reports: the path below tests/e2e with forward slashes,
 * nested directories included, as playwright.config.ts matches them. The weighted shards, the duration refresh
 * and the duration coverage test all read this list, so a spec Playwright runs is also scheduled and weighted.
 * @param {string} [directory]
 * @returns {string[]}
 */
export function e2eSpecFiles(directory = E2E_DIRECTORY) {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(/[\\/]/).join("/"))
    .filter((file) => file.endsWith(".spec.ts") && !file.split("/").includes("node_modules"))
    .sort();
}
