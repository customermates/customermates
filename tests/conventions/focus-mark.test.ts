import { join, relative } from "node:path";

import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText, walkFiles } from "./walk";

const MARKS = ["components/ui/focus-line.ts", "components/ui/focus-parts.ts"];
const STYLE_SHEETS = ["styles/globals.css", "styles/marketing.css"];
const LINE = { outline: "2px solid var(--ring)", "outline-offset": "2px" };

const OWN_MARK = /[^\s"'`]*focus[^\s"'`]*:-?(?:ring|outline|border|shadow)(?!\w)[^\s"'`]*/g;
const LINE_AT_REST = /(?<![\w:-])outline-hidden(?![\w-])/g;

type Source = { file: string; text: string };

function appSources(): Source[] {
  return UI_DIRECTORIES.flatMap((directory) =>
    walkFiles(join(REPO_ROOT, directory), (path) => /\.tsx?$/.test(path) && !path.includes("__tests__")),
  )
    .map((path) => ({ file: relative(REPO_ROOT, path), text: readSourceText(path) }))
    .filter(({ file }) => !MARKS.includes(file));
}

function classesMatching(pattern: RegExp, sources = appSources()) {
  return sources.flatMap(({ file, text }) =>
    text
      .split("\n")
      .flatMap((line, index) => [...line.matchAll(pattern)].map(([className]) => `${file}:${index + 1}: ${className}`)),
  );
}

/** What all rules of a style sheet together say about each selector that belongs to the keyboard. */
function marksIn(css: string) {
  const marks = new Map<string, Record<string, string>>();
  postcss.parse(css).walkRules(/:focus-visible/, (rule) => {
    const declared = rule.nodes.flatMap((node) => (node.type === "decl" ? [[node.prop, node.value]] : []));
    for (const selector of rule.selectors.filter((each) => each.includes(":focus-visible")))
      marks.set(selector, { ...marks.get(selector), ...Object.fromEntries(declared) });
  });
  return [...marks].map(([selector, mark]) => ({ selector, mark }));
}

function ringsWithoutLine(css: string) {
  return marksIn(css)
    .filter(({ mark }) => (mark["box-shadow"] ?? "none") !== "none" && !/\bsolid\b/.test(mark.outline ?? ""))
    .map(({ selector }) => selector);
}

function linesOfTheirOwn(css: string) {
  return marksIn(css)
    .filter(({ mark }) => (mark.outline ?? "none") !== "none")
    .filter(({ mark }) => mark.outline !== LINE.outline || mark["outline-offset"] !== LINE["outline-offset"])
    .map(({ selector }) => selector);
}

describe("one always sees where the keyboard is", () => {
  it(
    `takes every mark from ${MARKS.join(" or ")}, never a ring, line or edge of its own`,
    () => {
      expect(classesMatching(OWN_MARK)).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("switches the browser's line off with outline-none, because outline-hidden draws one at rest in the contrast mode", () => {
    expect(classesMatching(LINE_AT_REST)).toEqual([]);
  });

  it("recognizes a mark of its own and a line at rest, and leaves other changes alone", () => {
    const text = [
      'const ring = "rounded-lg focus-visible:ring-2";',
      'const edge = "group-focus-within/field:border-primary";',
      'const ground = "focus-visible:bg-accent focus-within:opacity-100";',
      'const atRest = "outline-hidden";',
      'const off = "outline-none";',
    ].join("\n");
    const sources = [{ file: "field.tsx", text }];
    expect(classesMatching(OWN_MARK, sources)).toEqual([
      "field.tsx:1: focus-visible:ring-2",
      "field.tsx:2: group-focus-within/field:border-primary",
    ]);
    expect(classesMatching(LINE_AT_REST, sources)).toEqual(["field.tsx:4: outline-hidden"]);
  });

  it.each(STYLE_SHEETS)(
    "draws a line wherever %s draws a ring, because the contrast mode drops shadows, and always the same line",
    (styleSheet) => {
      const css = readSourceText(join(REPO_ROOT, styleSheet));
      expect(ringsWithoutLine(css)).toEqual([]);
      expect(linesOfTheirOwn(css)).toEqual([]);
    },
  );

  it("recognizes a ring in the style sheet that has no line, and a line that differs from the others", () => {
    const css = `
      .tab:focus-visible { box-shadow: 0 0 0 3px var(--ring); outline: none; }
      .link:focus-visible { box-shadow: 0 0 0 3px var(--ring); outline: 1px solid var(--ring); }
      .chip:focus-visible { box-shadow: none; }
      .tile:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; }
      .card:hover, .card:has(:focus-visible) { box-shadow: var(--shadow-hover); }
      .card:has(:focus-visible) { outline: 2px solid var(--ring); outline-offset: 2px; }
    `;
    expect(ringsWithoutLine(css)).toEqual([".tab:focus-visible"]);
    expect(linesOfTheirOwn(css)).toEqual([".link:focus-visible", ".tile:focus-visible"]);
  });
});
