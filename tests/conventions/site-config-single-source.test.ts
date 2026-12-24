import { relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SUPPORT_EMAIL } from "@/core/config/brand";
import { REGISTERED_LOCALES } from "@/i18n/locale-registry";

import { readSourceText, REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const OWN_DOMAIN_ADDRESS = /[\w.+-]+@customermates\.com/giu;
const OWN_DOMAIN = /customermates\.com/iu;
const PRODUCT_SOURCE = /^(?:(?:app|components|constants|core|ee|features|hooks|i18n|workflows)\/.*|[\w.-]+)\.tsx?$/u;

function repoPath(path: string): string {
  return relative(REPO_ROOT, path);
}

function productFiles(): string[] {
  return walkFiles(REPO_ROOT, (path) => PRODUCT_SOURCE.test(repoPath(path)) && !path.includes("/__tests__/"));
}

describe("our domain and addresses", () => {
  it(
    "stand in one file of the product code, besides the people of the demo",
    () => {
      const holders = productFiles()
        .filter((path) => OWN_DOMAIN.test(readSourceText(path)))
        .map(repoPath)
        .sort();

      expect(holders).toEqual(["core/config/brand.ts", "core/config/synthetic-seed-user.ts"]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it.each(REGISTERED_LOCALES)("name one support address in the %s texts", (locale) => {
    const named = readSourceText(`${REPO_ROOT}/i18n/locales/${locale}.json`).match(OWN_DOMAIN_ADDRESS) ?? [];

    expect(new Set(named)).toEqual(new Set([SUPPORT_EMAIL]));
  });
});
