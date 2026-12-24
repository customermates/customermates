import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "./walk";

const read = (path: string) => readFileSync(join(REPO_ROOT, path), "utf8");

describe("long translated labels keep their meaning in narrow slots", () => {
  it("keeps the sidebar Ask Mate label on one line and lets its shortcut hint step aside instead", () => {
    const source = read("app/components/navigation/nav-header.tsx");
    const anchor = source.indexOf('id="nav-assistant"');
    const button = source.slice(anchor - 200, source.indexOf("</SidebarMenuButton>", anchor));
    expect(button).toContain("flex-wrap");
    expect(button).toMatch(/<span className="[^"]*whitespace-nowrap[^"]*">\{assistantLabel\}<\/span>/);
    expect(button).toMatch(/<ActiveShortcutKeys className="[^"]*ml-auto[^"]*h-8[^"]*" id="askMate" \/>/);
  });

  it.each(["app/components/command-palette/global-search-modal.tsx", "components/create-palette/create-palette.tsx"])(
    "wraps the footer hints of %s as whole units",
    (palette) => {
      expect(read(palette)).toMatch(
        /<div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t[^"]*">\s*<PaletteHint /,
      );
    },
  );

  it("never wraps inside a hint label", () => {
    expect(read("components/keyboard/palette-hint.tsx")).toMatch(
      /function PaletteHint\([^)]*\) \{\s*return \(\s*<div className="[^"]*whitespace-nowrap[^"]*">/,
    );
  });
});
