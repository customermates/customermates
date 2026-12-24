import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { OPEN_PLACES_FOLDER, changedPlaces, countPlaces, longerThanBefore, outsideExceptions } from "./open-places";
import { readSourceText, repoFiles } from "./walk";

const place = (file: string, line = 1) => ({ place: file, problem: `${file}:${line}: <button> is written by hand` });

describe("the places that a rule finds beside its list", () => {
  it("are counted per file, in the order of the names", () => {
    expect(Object.entries(countPlaces([place("b.tsx"), place("a.tsx"), place("b.tsx", 7)]))).toEqual([
      ["a.tsx", 1],
      ["b.tsx", 2],
    ]);
  });

  it("are none while every file has as many as the list names, wherever they stand in it", () => {
    expect(changedPlaces([place("a.tsx", 3), place("a.tsx", 90)], { "a.tsx": 2 })).toEqual([]);
  });

  it("are reported with their lines in a new file and in one that got another", () => {
    const found = [place("a.tsx", 3), place("b.tsx", 4), place("b.tsx", 5)];
    expect(changedPlaces(found, { "b.tsx": 1 }).slice(0, -1)).toEqual([
      "a.tsx: 1 places, the list names 0",
      "a.tsx:3: <button> is written by hand",
      "b.tsx: 2 places, the list names 1",
      "b.tsx:4: <button> is written by hand",
      "b.tsx:5: <button> is written by hand",
    ]);
  });

  it("are reported when they are gone, so that the list gets shorter with them", () => {
    expect(changedPlaces([place("a.tsx")], { "a.tsx": 2, "gone.tsx": 1 })).toEqual([
      "a.tsx: 1 places, the list names 2",
      "gone.tsx: 0 places, the list names 1",
      expect.stringContaining("RECORD_OPEN_PLACES=1"),
    ]);
  });
});

describe("the list of a rule", () => {
  it("may name other files than before this change, and never more places", () => {
    expect(longerThanBefore("sizes.json", '{ "moved.tsx": 2, "b.tsx": 1 }', '{ "a.tsx": 2, "b.tsx": 1 }')).toEqual([]);
    expect(longerThanBefore("sizes.json", '{ "a.tsx": 3 }', '{ "a.tsx": 1, "b.tsx": 1 }')).toEqual([
      "sizes.json: 3 places, 2 before this change",
    ]);
  });

  it("begins with what is there on the day the rule comes", () => {
    expect(longerThanBefore("sizes.json", '{ "a.tsx": 3 }', undefined)).toEqual([]);
  });

  it("belongs to a test that reads it", () => {
    const tests = repoFiles(["tests/conventions"], /\.test\.ts$/).map((file) => readSourceText(file));
    const unread = repoFiles([OPEN_PLACES_FOLDER], /./).filter(
      (file) => !tests.some((text) => text.includes(`openPlaces("${basename(file, ".json")}"`)),
    );
    expect(unread).toEqual([]);
  });
});

describe("the places that a rule finds beside its exceptions", () => {
  it("are those of files without a reason, and the exceptions that match nothing any more", () => {
    expect(outsideExceptions([place("a.tsx"), place("b.tsx", 2)], { "a.tsx": "why", "gone.tsx": "why" })).toEqual([
      "b.tsx:2: <button> is written by hand",
      "gone.tsx: the exception matches nothing any more, take it out",
    ]);
  });
});
