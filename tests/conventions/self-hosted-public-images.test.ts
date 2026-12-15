import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

import { COUNTRY_CODES } from "@/constants/countries";
import { flagImageSrc } from "@/core/utils/flag-image";
import { LOCALE_REGISTRY } from "@/i18n/locale-registry";

const RUNTIME_DIRECTORIES = ["app", "components", "features", "core", "constants", "i18n"];

const RETIRED_IMAGE_SOURCES = [
  "flagcdn.com",
  "uneed.best/POTW",
  "b.sf-syn.com",
  "twelve.tools/badge",
  "wired.business/badge",
  "open-launch.com/api/badge",
];

const OWN_IMAGE_HOSTS = new Set(["customermates.com"]);

const ABSOLUTE_IMAGE_URL = /https?:\/\/([^/"'`\s)]+)\/[^"'`\s)]*\.(?:png|svg|webp|jpe?g|gif|avif)\b/g;

function runtimeFiles() {
  return RUNTIME_DIRECTORIES.flatMap((dir) =>
    walkFiles(join(REPO_ROOT, dir), (path) => /\.(?:ts|tsx)$/.test(path) && !path.includes("/__tests__/")),
  );
}

function publicFile(src: string) {
  return join(REPO_ROOT, "public", src.replace(/^\//, ""));
}

describe("public images", () => {
  it(
    "load no badge or flag image from a third-party host",
    () => {
      const offenders: string[] = [];
      for (const path of runtimeFiles()) {
        const text = readFileSync(path, "utf8");
        const file = relative(REPO_ROOT, path);
        for (const source of RETIRED_IMAGE_SOURCES) if (text.includes(source)) offenders.push(`${file}: ${source}`);
        for (const [url, host] of text.matchAll(ABSOLUTE_IMAGE_URL)) {
          if (!OWN_IMAGE_HOSTS.has(host)) offenders.push(`${file}: ${url}`);
        }
      }

      expect(offenders).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("ship a flag file for every selectable country and every locale", () => {
    const codes = [...COUNTRY_CODES, ...Object.values(LOCALE_REGISTRY).map((row) => row.flagCode)];
    const missing = codes.filter((code) => !existsSync(publicFile(flagImageSrc(code))));

    expect(missing).toEqual([]);
  });

  it("ship every footer badge image it references", () => {
    const footerBadges = readFileSync(join(REPO_ROOT, "app", "components", "footer", "footer-badges.tsx"), "utf8");
    const sources = [...footerBadges.matchAll(/(?:light|dark): "([^"]+)"/g)].map((match) => match[1]);

    expect(sources.length).toBeGreaterThanOrEqual(14);
    for (const src of sources) {
      expect(src, src).toMatch(/^\/images\//);
      expect(existsSync(publicFile(src)), src).toBe(true);
    }
  });
});
