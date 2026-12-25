import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import {
  OPEN_PLACES_FOLDER,
  type OpenPlaces,
  changedPlaces,
  countPlaces,
  openPlacesOfPublicPages,
  outsideExceptions,
  risenPlaces,
} from "./open-places";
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
  const risen = (today: OpenPlaces, gone: string[]) =>
    risenPlaces("sizes.json", JSON.stringify(today), '{ "a.tsx": 2, "b.tsx": 1 }', (file) => !gone.includes(file));

  it.each([
    ["in one with another name", { "moved.tsx": 2, "b.tsx": 1 }, ["a.tsx"]],
    ["in one with another name and fewer places", { "moved.tsx": 1, "b.tsx": 1 }, ["a.tsx"]],
    ["in one that was there before", { "b.tsx": 3 }, ["a.tsx"]],
    ["in two", { "one.tsx": 1, "two.tsx": 1, "b.tsx": 1 }, ["a.tsx"]],
    ["in one together with those of another", { "joined.tsx": 3 }, ["a.tsx", "b.tsx"]],
  ])("may name the places of a file that is gone %s", (_, today, gone) => {
    expect(risen(today, gone)).toEqual([]);
  });

  it.each([
    ["for a repair in another file", { "a.tsx": 1, "b.tsx": 2 }, [], "b.tsx has 2 places, 1"],
    ["for a file that is repaired and still there", { "b.tsx": 3 }, [], "b.tsx has 3 places, 1"],
    ["in a new file", { "a.tsx": 1, "b.tsx": 1, "new.tsx": 1 }, [], "new.tsx has 1 places, 0"],
    ["beside a file that moved", { "moved.tsx": 2, "b.tsx": 2 }, ["a.tsx"], "b.tsx has 2 places, 1"],
    ["in the file that moved", { "moved.tsx": 3, "b.tsx": 1 }, ["a.tsx"], "moved.tsx has 3 places, 0"],
  ])("names no new place %s", (_, today, gone, problem) => {
    expect(risen(today, gone)).toEqual([
      `sizes.json: ${problem} before this change. Repair the new ones: only a file that is gone leaves its places to others`,
    ]);
  });

  it("begins with what is there on the day the rule comes", () => {
    expect(risenPlaces("sizes.json", '{ "a.tsx": 3 }', undefined, () => true)).toEqual([]);
  });

  it("has no room for the app, when only public pages still break the rule", () => {
    const rule = "raw-overlays";
    const listed = JSON.parse(readSourceText(`${OPEN_PLACES_FOLDER}/${rule}.json`)) as OpenPlaces;
    const onPublicPages = Object.keys(listed).flatMap((file) =>
      Array.from({ length: listed[file] }, () => place(file)),
    );
    expect(openPlacesOfPublicPages(rule, [...onPublicPages, place("components/ui/a.tsx", 3)])).toEqual([
      "components/ui/a.tsx:3: <button> is written by hand",
    ]);
  });

  it("belongs to a test that reads it", () => {
    const tests = repoFiles(["tests/conventions"], /\.test\.ts$/).map((file) => readSourceText(file));
    const unread = repoFiles([OPEN_PLACES_FOLDER], /./).filter(
      (file) => !tests.some((text) => new RegExp(`openPlaces\\w*\\("${basename(file, ".json")}"`).test(text)),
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
