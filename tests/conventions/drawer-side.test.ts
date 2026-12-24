import { join, relative } from "path";

import ts from "typescript";
import { describe, it, expect } from "vitest";

import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_ROOT, parseSource, readSourceText, walkFiles } from "./walk";

function sideAttributes(file: string, tagName: string) {
  const source = parseSource(file, readSourceText(file));
  const found: Array<{ value: string | null; line: number }> = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === tagName
    ) {
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || attribute.name.getText(source) !== "side") continue;
        const initializer = attribute.initializer;
        found.push({
          value: initializer && ts.isStringLiteral(initializer) ? initializer.text : null,
          line: source.getLineAndCharacterOfPosition(attribute.getStart(source)).line + 1,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const PUBLIC_NAVBAR = "app/components/public-navigation/public-navbar.tsx";

const sources = UI_DIRECTORIES.flatMap((folder) =>
  walkFiles(join(REPO_ROOT, folder), (path) => path.endsWith(".tsx")),
);

describe("sheet side placement (rule 60: every sheet opens from the right)", () => {
  it("opens the shared AppModal sheet from the right only", () => {
    expect(sideAttributes(join(REPO_ROOT, "components/modal/app-modal.tsx"), "SheetContent")).toEqual([
      expect.objectContaining({ value: "right" }),
    ]);
  });

  it("opens the public marketing navbar menu full screen from the top", () => {
    const source = readSourceText(join(REPO_ROOT, PUBLIC_NAVBAR));

    expect(sideAttributes(join(REPO_ROOT, PUBLIC_NAVBAR), "SheetContent")).toEqual([
      expect.objectContaining({ value: "top" }),
    ]);
    expect(source).toContain("inset-0 h-dvh max-h-none");
  });

  it("never lets an AppModal caller choose a sheet side", () => {
    const offenders = sources.flatMap((file) =>
      sideAttributes(file, "AppModal").map(({ line }) => `${relative(REPO_ROOT, file)}:${line}`),
    );

    expect(offenders).toEqual([]);
  });

  it("opens every sheet with a fixed side from the right", () => {
    const offenders = sources.flatMap((file) =>
      sideAttributes(file, "SheetContent")
        .filter(({ value }) => value !== null && value !== "right")
        .filter(() => relative(REPO_ROOT, file) !== PUBLIC_NAVBAR)
        .map(({ value, line }) => `${relative(REPO_ROOT, file)}:${line} side="${value}"`),
    );

    expect(offenders).toEqual([]);
  });

  it("opens the record sheet as a shared AppModal sheet", () => {
    const source = readSourceText(
      join(REPO_ROOT, "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor.tsx"),
    );

    expect(source).toMatch(/<AppModal\b[^>]*\bsheet\b/);
  });
});
