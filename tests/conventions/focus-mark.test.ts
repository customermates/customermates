import { join, relative } from "node:path";

import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, UI_DIRECTORIES, readSourceText, walkFiles } from "./walk";

const MARKS = "components/ui/focus-line.ts";
const STYLE_SHEET = "styles/globals.css";
const PUBLIC_PAGES = ["app/[locale]/(static)/", "components/marketing/"];

const OWN_MARK = /[^\s"'`]*focus[^\s"'`]*:-?(?:ring|outline|border|shadow)(?!\w)[^\s"'`]*/g;
const LINE_AT_REST = /(?<![\w:-])outline-hidden(?![\w-])/g;

function appSources() {
  return UI_DIRECTORIES.flatMap((directory) =>
    walkFiles(join(REPO_ROOT, directory), (path) => /\.tsx?$/.test(path) && !path.includes("__tests__")),
  )
    .map((path) => ({ file: relative(REPO_ROOT, path), text: readSourceText(path) }))
    .filter(({ file }) => file !== MARKS && !PUBLIC_PAGES.some((page) => file.startsWith(page)));
}

function classesMatching(pattern: RegExp) {
  return appSources().flatMap(({ file, text }) =>
    text
      .split("\n")
      .flatMap((line, index) => [...line.matchAll(pattern)].map(([className]) => `${file}:${index + 1}: ${className}`)),
  );
}

function valueOf(rule: Rule, property: string) {
  const [found] = rule.nodes.flatMap((node) => (node.type === "decl" && node.prop === property ? [node.value] : []));
  return found ?? "";
}

function ringsWithoutLine(css: string) {
  const found: string[] = [];
  postcss.parse(css).walkRules(/:focus-visible/, (rule) => {
    const ring = valueOf(rule, "box-shadow");
    if (ring && ring !== "none" && !/\bsolid\b/.test(valueOf(rule, "outline"))) found.push(rule.selector);
  });
  return found;
}

describe("one always sees where the keyboard is", () => {
  it(
    `takes every mark from ${MARKS}, never a ring, line or edge of its own`,
    () => {
      expect(classesMatching(OWN_MARK)).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("switches the browser's line off with outline-none, because outline-hidden draws one at rest in the contrast mode", () => {
    expect(classesMatching(LINE_AT_REST)).toEqual([]);
  });

  it("draws a line wherever the style sheet draws a ring, because the contrast mode drops shadows", () => {
    expect(ringsWithoutLine(readSourceText(join(REPO_ROOT, STYLE_SHEET)))).toEqual([]);
  });
});
