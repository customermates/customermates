import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT, hasDirective, isTestPath, parseSource, readSourceText, repoFiles, walkFiles } from "./walk";

const THIS_FILE = "tests/conventions/walk.test.ts";

describe("reading the repository in a convention test", () => {
  it("refuses a folder that does not exist, because a misspelled one would let every rule pass", () => {
    expect(() => repoFiles(["tests/convention"], /\.ts$/)).toThrow("tests/convention");
    expect(() => walkFiles(join(REPO_ROOT, "tests/convention"), () => true)).toThrow("tests/convention");
  });

  it("lists files by their path from the root and leaves out installed and generated folders", () => {
    expect(repoFiles(["tests"], /\/walk\.test\.ts$/)).toEqual([THIS_FILE]);
    const folders = new Set(walkFiles(REPO_ROOT, () => true).flatMap((path) => path.split("/")));
    for (const skipped of ["node_modules", ".next", "generated", ".git"])
      expect(folders, skipped).not.toContain(skipped);
  });

  it("leaves them out as well in a second checkout, where node_modules is a link and .git a file", () => {
    const checkout = mkdtempSync(join(tmpdir(), "second-checkout-"));
    try {
      writeFileSync(join(checkout, "page.tsx"), "");
      writeFileSync(join(checkout, ".git"), "gitdir: elsewhere\n");
      symlinkSync(join(REPO_ROOT, "node_modules"), join(checkout, "node_modules"), "dir");
      expect(walkFiles(checkout, () => true)).toEqual([join(checkout, "page.tsx")]);
    } finally {
      rmSync(checkout, { recursive: true, force: true });
    }
  });

  it("leaves out legacy and reference only at the root, because a feature may have the same name", () => {
    const folder = mkdtempSync(join(tmpdir(), "walk-"));
    try {
      const sources = ["legacy", "reference"].map((name) => join(folder, name, "source.ts"));
      for (const source of sources) {
        mkdirSync(join(source, ".."));
        writeFileSync(source, "");
      }
      expect(walkFiles(folder, () => true).sort()).toEqual(sources);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("reads and parses a file by its path from the root or by its whole path", () => {
    expect(readSourceText(THIS_FILE)).toBe(readSourceText(join(REPO_ROOT, THIS_FILE)));
    expect(parseSource(THIS_FILE).text).toBe(readSourceText(THIS_FILE));
    expect(parseSource("sample.ts", "const a = 1;").text).toBe("const a = 1;");
    expect(parseSource("sample.ts", "const b = 2;").text).toBe("const b = 2;");
  });

  it("knows a test and a directive at the top of a file", () => {
    expect(isTestPath(THIS_FILE)).toBe(true);
    expect(isTestPath("components/ui/button.tsx")).toBe(false);
    expect(hasDirective(THIS_FILE, "use client")).toBe(false);
  });
});
