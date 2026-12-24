import ts from "typescript";
import { describe, expect, it } from "vitest";

import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { parseSource, readSourceText, REPO_SCAN_TIMEOUT_MS, repoFiles } from "./walk";

const TOOL_DIRECTIVE = /^\s*(eslint-|@ts-|prettier-)/;
const TRIPLE_SLASH_REFERENCE = /^\/\/\/\s*<reference/;

function commentRangesOf(source: ts.SourceFile, text: string) {
  const seen = new Set<number>();
  const ranges: ts.CommentRange[] = [];
  const collect = (node: ts.Node) => {
    const children = node.getChildren(source);
    if (children.length > 0) {
      for (const child of children) collect(child);
      return;
    }
    const pos = node.getFullStart();
    for (const range of [...(ts.getLeadingCommentRanges(text, pos) ?? []), ...(ts.getTrailingCommentRanges(text, pos) ?? [])]) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      ranges.push(range);
    }
  };
  collect(source);
  return ranges;
}

function speaksToATool(raw: string) {
  if (TRIPLE_SLASH_REFERENCE.test(raw)) return true;
  return TOOL_DIRECTIVE.test(raw.replace(/^\/\/+/, "").replace(/^\/\*+/, ""));
}

function commentLines(): string[] {
  const violations: string[] = [];
  for (const file of repoFiles(APPLICATION_DIRECTORIES, /\.(ts|tsx)$/)) {
    const text = readSourceText(file);
    if (!text.includes("//") && !text.includes("/*")) continue;
    const source = parseSource(file, text);
    for (const range of commentRangesOf(source, text)) {
      const raw = text.slice(range.pos, range.end);
      if (speaksToATool(raw)) continue;
      violations.push(`${file}:${source.getLineAndCharacterOfPosition(range.pos).line + 1}: ${raw.split("\n")[0]}`);
    }
  }
  return violations;
}

describe("no code comments", () => {
  it(
    "application code contains no comment lines",
    () => {
      const violations = commentLines();
      expect(violations, violations.join("\n")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("detects comments in synthetic sources", () => {
    const text = 'const a = 1; // note\nconst b = "https://x.y//z";\nconst r = /https?:\\/\\//;\n{/* jsx */}\n';
    const source = ts.createSourceFile("probe.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    expect(commentRangesOf(source, text).map((range) => text.slice(range.pos, range.end))).toEqual([
      "// note",
      "/* jsx */",
    ]);
  });
});
