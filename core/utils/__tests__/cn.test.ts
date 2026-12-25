import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { cn } from "../cn";

const STYLE_SHEET = readFileSync(new URL("../../../styles/globals.css", import.meta.url), "utf8");
const TEXT_SIZES = [...STYLE_SHEET.matchAll(/^ {2}--text-(?!color-)([a-z\d]+):/gm)].map(([, name]) => `text-${name}`);

describe("cn", () => {
  it("lets the later one of two classes for the same property count", () => {
    expect(cn("px-2 text-sm", "px-4", { "text-base": false })).toBe("text-sm px-4");
  });

  it("finds the text sizes this product adds to the scale", () => {
    expect(TEXT_SIZES).toEqual(["text-micro", "text-table"]);
  });

  it.each(["text-micro", "text-table"])("reads %s as a size: beside a colour both stay", (size) => {
    expect(cn(size, "text-muted-foreground")).toBe(`${size} text-muted-foreground`);
    expect(cn("text-muted-foreground", size)).toBe(`text-muted-foreground ${size}`);
  });

  it.each(["text-micro", "text-table"])("reads %s as a size: of two sizes the later one stays", (size) => {
    expect(cn("text-sm", size)).toBe(size);
    expect(cn(size, "text-sm")).toBe("text-sm");
  });
});
