import { describe, expect, it } from "vitest";

import { type ModuleReference, WHOLE_MODULE, fixtureGraph, moduleReferences, referencesTo } from "./module-graph";

function referencesOf(text: string): ModuleReference[] {
  return moduleReferences(fixtureGraph({ "example.ts": text }).source("example.ts"));
}

const ONE = { name: "one", local: "one" };
const TWO_AS_SECOND = { name: "two", local: "second" };

describe("what a file takes from another module", () => {
  it.each([
    ['import own from "./a";', [{ name: "default", local: "own" }]],
    ['import { one, two as second } from "./a";', [ONE, TWO_AS_SECOND]],
    ['import { type One, two } from "./a";', [{ name: "two", local: "two" }]],
    ['import * as all from "./a";', [{ name: WHOLE_MODULE, local: "all" }]],
    ['import all = require("./a");', [{ name: WHOLE_MODULE, local: "all" }]],
    ['import "./a";', []],
    ['export { one, type Two, three as third } from "./a";', [{ name: "one" }, { name: "three" }]],
    ['export * from "./a";', [{ name: WHOLE_MODULE }]],
    ['export * as all from "./a";', [{ name: WHOLE_MODULE }]],
    ['const all = require("./a");', [{ name: WHOLE_MODULE }]],
    ['const { one, two: second } = require("./a");', [ONE, TWO_AS_SECOND]],
  ])("reads the names of %s", (text, names) => {
    expect(referencesOf(text)).toEqual([{ specifier: "./a", line: 1, typeOnly: false, lazy: false, names }]);
  });

  it.each([
    ['const all = await import("./a");', [{ name: WHOLE_MODULE }]],
    ['const { one, two: second } = await import("./a");', [ONE, TWO_AS_SECOND]],
    ['const { one, ...rest } = await import("./a");', [ONE, { name: WHOLE_MODULE, local: "rest" }]],
    ['dynamic(() => import("./a").then((loaded) => loaded.One));', [{ name: WHOLE_MODULE }]],
  ])("knows that %s is loaded later", (text, names) => {
    expect(referencesOf(text)).toEqual([{ specifier: "./a", line: 1, typeOnly: false, lazy: true, names }]);
  });

  it.each([
    'import type { One } from "./a";',
    'import { type One, type Two } from "./a";',
    'export type { One } from "./a";',
    'export { type One } from "./a";',
    'import type all = require("./a");',
    'type One = import("./a").One;',
  ])("takes nothing at run time through %s", (text) => {
    expect(referencesOf(text)).toEqual([{ specifier: "./a", line: 1, typeOnly: true, lazy: false, names: [] }]);
  });

  it.each([
    "import(`./pages/${name}.json`)",
    'import("./pages/" + name + ".json")',
    "import(`./pages/${name}` + `.json`)",
  ])("keeps the hole in the address of %s, because a bundler takes every file that fits", (text) => {
    expect(referencesOf(`const page = await ${text};`)).toEqual([
      expect.objectContaining({ specifier: "./pages/${name}.json", lazy: true }),
    ]);
  });

  it("names the line of the address and leaves out what only looks like an import", () => {
    const text = ["import {", "  one,", '} from "./a";', "const text = 'import two from \"./b\"';", "load(name);"];
    expect(referencesOf(text.join("\n")).map(({ specifier, line }) => [specifier, line])).toEqual([["./a", 3]]);
  });
});

describe("the part of a file that names modules", () => {
  function addressesIn(text: string): string[] {
    const references = fixtureGraph({ "example.ts": text }).references("example.ts");
    return references.map(({ specifier }) => specifier);
  }

  it("ends behind the last address, also with comments in front of it", () => {
    const text = ['import { one } from /** "./b" **//* * / */ // "./c"', '  "./a";', "const text = 'from \"./d\"';"];
    expect(addressesIn(text.join("\n"))).toEqual(["./a"]);
  });

  it("is looked for in one pass where comment follows comment and no address comes", () => {
    expect(addressesIn(`import /*${"*//*".repeat(1_000)}`)).toEqual([]);
  });
});

describe("references to one module", () => {
  const files = {
    "app/page.ts": 'import { read } from "@/core/store";\nimport { write } from "@/core/writer";\n',
    "app/other.ts": 'export const note = "core/store is somewhere else";\n',
  };

  it("come with the file they stand in", () => {
    expect(referencesTo(/\/store$/, Object.keys(files), fixtureGraph(files))).toEqual([
      expect.objectContaining({ file: "app/page.ts", specifier: "@/core/store", line: 1 }),
    ]);
  });
});
