import ts from "typescript";
import { describe, expect, it } from "vitest";

import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, parseSource, readSourceText, repoFiles } from "./walk";

/** The places where something can be dragged. Unless they say how, dnd-kit speaks English there and reads out inner ids. */
function dragPlaces(file: string, text = readSourceText(file)): { place: string; announced: boolean }[] {
  const source = parseSource(file, text);
  const places: { place: string; announced: boolean }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningLikeElement(node) && node.tagName.getText(source) === "DndContext") {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      const announced = node.attributes.properties.some(
        (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === "accessibility",
      );
      places.push({ place: `${file}:${line + 1}`, announced });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return places;
}

describe("moving something with the keyboard", () => {
  it(
    "is announced in the language of the app wherever something can be dragged",
    () => {
      const places = repoFiles(UI_DIRECTORIES, /\.tsx$/)
        .filter((file) => !isTestPath(file))
        .flatMap((file) => dragPlaces(file));

      expect(places.length).toBeGreaterThan(5);
      expect(places.filter(({ announced }) => !announced).map(({ place }) => place)).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("recognizes a place that says nothing of its own", () => {
    expect(dragPlaces("silent.tsx", "const list = <DndContext sensors={sensors}>{rows}</DndContext>;")).toEqual([
      { place: "silent.tsx:1", announced: false },
    ]);
    expect(dragPlaces("spoken.tsx", "const list = <DndContext accessibility={accessibility} />;")).toEqual([
      { place: "spoken.tsx:1", announced: true },
    ]);
  });
});
