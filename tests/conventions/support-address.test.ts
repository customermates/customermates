import { relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SUPPORT_EMAIL } from "@/core/config/brand";
import { REGISTERED_LOCALES } from "@/i18n/locale-registry";

import { readSourceText, REPO_ROOT, walkFiles } from "./walk";

const OWN_DOMAIN_ADDRESS = /[\w.+-]+@customermates\.com/giu;
const PRODUCT_SOURCE = /^(?:app|components|core|ee|features|i18n|workflows)\/.*\.tsx?$/u;

function repoPath(path: string): string {
  return relative(REPO_ROOT, path);
}

describe("support address", () => {
  it("stands in one file of the product code", () => {
    const holders = walkFiles(REPO_ROOT, (path) => PRODUCT_SOURCE.test(repoPath(path)) && !path.includes("/__tests__/"))
      .filter((path) => readSourceText(path).match(OWN_DOMAIN_ADDRESS))
      .map(repoPath)
      .sort();

    expect(holders).toEqual(["core/config/brand.ts", "core/config/synthetic-seed-user.ts"]);
  });

  it.each(REGISTERED_LOCALES)("is the address the %s texts name", (locale) => {
    const named = readSourceText(`${REPO_ROOT}/i18n/locales/${locale}.json`).match(OWN_DOMAIN_ADDRESS) ?? [];

    expect(new Set(named)).toEqual(new Set([SUPPORT_EMAIL]));
  });
});
