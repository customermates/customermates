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

  it("gives the copy icon its own room on touch, so an address is cut only where there is none", () => {
    const source = read("components/shared/copyable-text.tsx");
    expect(source).toMatch(/const containerClass =\s*"[^"]* touch-input:pr-\[1\.25em\]"/);
    expect(source.match(/[^\s"]*:max-w-\[calc\(100%_-_1\.25em\)\]/g)).toEqual([
      "fine-hover:group-hover/copyable-text:max-w-[calc(100%_-_1.25em)]",
      "fine-hover:group-focus-within/copyable-text:max-w-[calc(100%_-_1.25em)]",
    ]);
  });

  it.each([
    "app/[locale]/(protected)/w/[workspace]/settings/(account)/components/api-keys-section.tsx",
    "app/[locale]/(protected)/w/[workspace]/configure/components/configure-list-pane.tsx",
    "components/agent-keys/agent-keys-card.tsx",
    "components/agent-runners/agent-runners-card.tsx",
  ])("lays the rows of %s out by the room beside the sidebar, not by the window", (list) => {
    expect(read(list).match(/(?<=[\s"])(?:sm|md|lg):[^\s"]+/g) ?? []).toEqual(
      list.includes("configure-list-pane") ? ["md:p-6", "md:p-6", "md:px-6"] : [],
    );
  });

  it("never wraps inside a hint label", () => {
    expect(read("components/keyboard/palette-hint.tsx")).toMatch(
      /function PaletteHint\([^)]*\) \{\s*return \(\s*<div className="[^"]*whitespace-nowrap[^"]*">/,
    );
  });
});
