import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { numberReaders } from "../number-readers";

const readersIn = (text: string) => problemsOf(numberReaders("sample.ts", text));

describe("a place that reads a typed number in its own way", () => {
  it.each([
    'const a = Number(text.replace(/\\./g, "").replace(",", "."));',
    'const a = parseFloat(text.replaceAll(",", "."));',
    'const a = Number.parseFloat(text.trim().replace(/[.\\s]/g, ""));',
    'const a = +text.replace(",", ".");',
    'const a = Number(text.split(",").join("."));',
    'const a = Number(text.replace(/\\.(?=\\d{3})/g, ""));',
    'const a = Number(text.replace(/(\\d)\\.(\\d{3})/g, "$1$2"));',
    'const a = { kind: "decimal", value: text.trim().replace(",", ".") };',
  ])("is found: %s", (reader) => {
    expect(readersIn(reader)).toEqual(["sample.ts:1"]);
  });

  it("is found when the changed text is converted later", () => {
    expect(
      readersIn(
        'let plain = text;\nif (text.includes(".")) plain = text.replace(/\\./g, "");\nconst a = Number(plain);',
      ),
    ).toEqual(["sample.ts:3"]);
    expect(
      readersIn('function read(text) {\n  const plain = text.replace(/\\./g, "");\n  return () => Number(plain);\n}'),
    ).toEqual(["sample.ts:3"]);
  });

  it("is found when a constant of the file holds the pattern", () => {
    expect(readersIn('const POINTS = /\\./g;\nconst read = (text) => Number(text.replace(POINTS, ""));')).toEqual([
      "sample.ts:2",
    ]);
    expect(readersIn('import { POINTS } from "./patterns";\nconst a = Number(text.replace(POINTS, ""));')).toEqual([]);
  });

  it("is found as well where a version is cut at its first point, which can be split instead", () => {
    expect(readersIn('const major = Number(version.replace(/\\..*$/, ""));')).toEqual(["sample.ts:1"]);
    expect(readersIn('const major = Number(version.split(".")[0]);')).toEqual([]);
  });

  it.each([
    "const a = Number(text);",
    'const a = Number(id.replace("order-", ""));',
    'const a = Number(name.replace(".mdx", ""));',
    'const a = Number(name.replace(/\\.mdx$/, ""));',
    'const a = Number(text.split(",")[0]);',
    'const a = Number(time.replace(/(\\.\\d{6})\\d+/, "$1"));',
    'const a = value.toFixed(2).replace(".", ",");',
    'const slug = (text) => { const plain = text.replace(".", "-"); return plain; };\nconst read = (plain) => Number(plain);',
  ])("is not seen where no number is typed: %s", (other) => {
    expect(readersIn(other)).toEqual([]);
  });
});
