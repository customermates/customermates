import { Mark, Node } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";

import { editorSchema } from "../document-schema";
import { parseMarkdownToJSON, sameApartFromBlanks, serializeJSONToMarkdown } from "../markdown";

type Json = { type: string; attrs?: object; content?: Json[]; marks?: Json[]; text?: string };

const MARKS: Record<string, Json> = {
  bold: { type: "bold" },
  italic: { type: "italic" },
  strike: { type: "strike" },
  code: { type: "code" },
  link: { type: "link", attrs: { href: "https://example.com/page" } },
};

const text = (value: string, ...marks: string[]): Json => ({
  type: "text",
  text: value,
  marks: Mark.setFrom(marks.map((mark) => Mark.fromJSON(editorSchema, MARKS[mark]))).map((mark) => mark.toJSON()),
});
const lineBreak = (...marks: string[]): Json => ({ ...text("", ...marks), type: "hardBreak", text: undefined });
const paragraph = (...content: Json[]): Json => ({ type: "paragraph", content });
const item = (...content: Json[]): Json => ({ type: "listItem", content });
const bullets = (...content: Json[]): Json => ({ type: "bulletList", content });
const numbers = (start: number, ...content: Json[]): Json => ({ type: "orderedList", attrs: { start }, content });
const check = (checked: boolean, ...content: Json[]): Json => ({ type: "taskItem", attrs: { checked }, content });
const heading = (level: number, ...content: Json[]): Json => ({ type: "heading", attrs: { level }, content });
const code = (value: string): Json => ({ type: "codeBlock", content: [text(value)] });
const row = (cell: string, value: string): Json => ({
  type: "tableRow",
  content: [{ type: cell, content: [paragraph(text(value))] }],
});

const BLOCKS: Record<string, Json> = {
  paragraph: paragraph(text("words")),
  "empty line": paragraph(),
  "heading 1": heading(1, text("one")),
  "heading 3": heading(3, text("three")),
  bullets: bullets(item(paragraph(text("one"))), item(paragraph(text("two")))),
  "bullets in bullets": bullets(item(paragraph(text("one")), bullets(item(paragraph(text("two")))))),
  "bullets with empty points": bullets(item(paragraph()), item(paragraph(text("two"))), item(paragraph())),
  numbers: numbers(1, item(paragraph(text("one"))), item(paragraph(text("two")))),
  "numbers from 9": numbers(
    9,
    item(paragraph(text("nine"))),
    item(paragraph(text("ten")), paragraph(text("more")), bullets(item(paragraph(text("in"))))),
  ),
  "check list": {
    type: "taskList",
    content: [check(true, paragraph(text("one"))), check(false, paragraph(text("two")))],
  },
  "check list with empty points": {
    type: "taskList",
    content: [check(true, paragraph()), check(false, paragraph(text("two"))), check(false, paragraph())],
  },
  quote: { type: "blockquote", content: [paragraph(text("one")), bullets(item(paragraph(text("two"))))] },
  code: code("const one = 1;\n\n  - two"),
  "code with a fence": code("one\n```\ntwo"),
  "empty code": { type: "codeBlock" },
  line: { type: "horizontalRule" },
  table: { type: "table", content: [row("tableHeader", "one"), row("tableCell", "two")] },
  picture: paragraph({ type: "image", attrs: { src: "https://example.com/one.png", alt: "one" } }),
};

const PLACES: Record<string, (...content: Json[]) => Json> = {
  "on the page": (...content) => ({ type: "doc", content }),
  "in a quote": (...content) => ({ type: "doc", content: [{ type: "blockquote", content }] }),
  "in a point": (...content) => ({
    type: "doc",
    content: [bullets(item(paragraph(text("before")), ...content), item(paragraph(text("after"))))],
  }),
  "in a number": (...content) => ({
    type: "doc",
    content: [numbers(10, item(paragraph(text("before")), ...content), item(paragraph(text("after"))))],
  }),
};

const LINES: Record<string, (mark: string) => Json[]> = {
  "whole line": (mark) => [text("one", mark)],
  start: (mark) => [text("one", mark), text(" two")],
  middle: (mark) => [text("one "), text("two", mark), text(" three")],
  end: (mark) => [text("one "), text("two", mark)],
  "inside a word": (mark) => [text("one"), text("two", mark), text("three")],
  "blanks inside": (mark) => [text("one"), text(" two ", mark), text("three")],
  "only a blank": (mark) => [text("one"), text(" ", mark), text("two")],
  "sign before a word": (mark) => [text("one:", mark), text("two")],
  "sign after a word": (mark) => [text("one"), text("(two)", mark), text(" three")],
  "break inside": (mark) => [text("one", mark), lineBreak(mark), text("two", mark)],
  "two breaks inside": (mark) => [text("one", mark), lineBreak(mark), lineBreak(mark), text("two", mark)],
  "break at the end": (mark) => [text("one", mark), lineBreak(mark), text("two")],
  "two breaks at the end": (mark) => [text("one", mark), lineBreak(mark), lineBreak(mark), text("two")],
  "break at the end of the block": (mark) => [text("one", mark), lineBreak(mark), lineBreak(mark)],
  "two breaks at the start": (mark) => [text("one"), lineBreak(mark), lineBreak(mark), text("two", mark)],
  "break at the start of the block": (mark) => [lineBreak(mark), text("one", mark)],
  "break and a blank": (mark) => [text("one", mark), lineBreak(mark), text(" ", mark), text("two")],
  "breaks without words": (mark) => [text("one"), lineBreak(mark), lineBreak(mark), text("two")],
};

const TWO_MARKS: Record<string, (outer: string, inner: string) => Json[]> = {
  "inner at the start": (outer, inner) => [text("one", outer, inner), text(" two", outer)],
  "inner in the middle": (outer, inner) => [text("one ", outer), text("two", outer, inner), text(" three", outer)],
  "inner at the end": (outer, inner) => [text("one ", outer), text("two", outer, inner)],
  "side by side": (outer, inner) => [text("one", outer), text("two", inner)],
  overlapping: (outer, inner) => [text("one ", outer), text("two ", outer, inner), text("three", inner)],
  "two breaks at the end of both": (outer, inner) => [
    text("one", outer, inner),
    lineBreak(outer, inner),
    lineBreak(outer, inner),
    text("two"),
  ],
};

const PLAIN_LINES = [
  ...["- one", "-", "+ one", "* one", "*", "1. one", "1) one", "12.", "# one", "#", "> one", "===", "=", "---", "--"],
  ...["***", "___", "```", "~~~", "| one |", "|---|", ":--|--:", "[x] one", "[ ] one", "[one]: two", "![one](two)"],
  ...["<b>one</b>", "<https://example.com>", "Ada <ada@example.com>", "https://example.com", "&copy;", "&amp;", "R&D"],
  ...[
    "_one_",
    "one_two_three",
    "*one*",
    "~~one~~",
    "`one`",
    "one\\",
    "\\",
    "C #",
    "    one",
    "\tone",
    " - one",
    "one  ",
  ],
];

function changes(document: Json): boolean {
  const written = Node.fromJSON(editorSchema, document).toJSON() as object;
  const markdown = serializeJSONToMarkdown(written);
  const stored = parseMarkdownToJSON(markdown);
  const storedAgain = parseMarkdownToJSON(serializeJSONToMarkdown(stored));

  return !sameApartFromBlanks(written, stored) || !sameApartFromBlanks(stored, storedAgain);
}

const changedCases = (cases: Record<string, Json>) =>
  Object.entries(cases).flatMap(([name, document]) => (changes(document) ? [name] : []));

describe("text saved as Markdown and read back", () => {
  it.each(Object.entries(PLACES))("keeps every block after every other block %s", (_place, document) => {
    const cases: Record<string, Json> = {};
    for (const [first, one] of Object.entries(BLOCKS)) {
      for (const [second, two] of Object.entries(BLOCKS)) {
        cases[`${first}, ${second}`] = document(one, two);
        cases[`${first}, empty line, ${second}`] = document(one, paragraph(), two);
      }
    }

    expect(changedCases(cases)).toEqual([]);
  });

  it("keeps every mark in every place of a line", () => {
    const cases: Record<string, Json> = {};
    for (const mark of Object.keys(MARKS)) {
      for (const [place, line] of Object.entries(LINES)) {
        cases[`${mark}, ${place}`] = PLACES["on the page"](paragraph(...line(mark)), paragraph(text("after")));
        cases[`${mark}, ${place}, in a point`] = PLACES["in a point"](paragraph(...line(mark)));
      }
    }

    const signs = ["bold", "italic", "strike"].flatMap((mark) =>
      ["sign before a word", "sign after a word"].flatMap((place) => [
        `${mark}, ${place}`,
        `${mark}, ${place}, in a point`,
      ]),
    );
    expect(changedCases(cases)).toEqual(signs);
  });

  it("keeps two marks that meet", () => {
    const marks = ["bold", "italic", "strike", "link"];
    const cases: Record<string, Json> = {};
    for (const outer of marks) {
      for (const inner of marks.filter((mark) => mark !== outer)) {
        for (const [place, line] of Object.entries(TWO_MARKS))
          cases[`${outer}, ${inner}, ${place}`] = PLACES["on the page"](paragraph(...line(outer, inner)));
      }
    }

    expect(changedCases(cases)).toEqual([
      "link, bold, overlapping",
      "link, italic, overlapping",
      "link, strike, overlapping",
    ]);
  });

  it("keeps a plain line that looks like Markdown", () => {
    const cases: Record<string, Json> = {};
    for (const line of PLAIN_LINES) {
      for (const [place, document] of Object.entries(PLACES)) {
        cases[`${line} ${place}`] = document(paragraph(text(line)));
        cases[`${line} after a break ${place}`] = document(paragraph(text("a | b"), lineBreak(), text(line)));
        cases[`${line} between two breaks ${place}`] = document(
          paragraph(text("one"), lineBreak(), text(line), lineBreak(), text("two")),
        );
      }
      cases[`${line} in bold after a break`] = PLACES["on the page"](
        paragraph(text("one", "bold"), lineBreak("bold"), text(line, "bold")),
      );
      cases[`${line} as a heading`] = PLACES["on the page"](heading(2, text(line)));
      cases[`${line} in a check list`] = PLACES["on the page"]({
        type: "taskList",
        content: [check(false, paragraph(text(line)))],
      });
      cases[`${line} in a table`] = PLACES["on the page"]({
        type: "table",
        content: [row("tableHeader", line), row("tableCell", line)],
      });
    }

    expect(changedCases(cases)).toEqual([]);
  });
});
