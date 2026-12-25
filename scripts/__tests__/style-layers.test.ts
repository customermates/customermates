import type { AcceptedPlugin } from "postcss";

import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { beforeAll, describe, expect, it } from "vitest";

import { calendarEntryColorStyle } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-calendar-layout";
import { CHIP_COLORS } from "@/constants/chip-colors";
import { brandLuminance } from "@/features/workspace-brand/brand-color";

const THEMES = [
  { theme: "light", selector: ":root" },
  { theme: "dark", selector: ".dark" },
];
const READABLE_CONTRAST = 4.5;
const BUTTON_TINTS = fs
  .readFileSync(path.join(process.cwd(), "components/ui/button.tsx"), "utf8")
  .split("\n")
  .filter((line) => /[\s"]text-destructive[\s"]/.test(line))
  .flatMap((line) => [...line.matchAll(/bg-destructive\/(\d+)/g)].map(([, percent]) => Number(percent) / 100));
const RED_TINTS = [...new Set([0, 0.05, 0.08, 0.1, 0.12, 0.2, ...BUTTON_TINTS])];

function declarationsOf(css: string, selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.some((entry) => entry.replaceAll('"', "") === selector)) return;
    rule.walkDecls((declaration) => {
      found[declaration.prop] = declaration.value;
    });
  });
  return found;
}

function layerOf(rule: postcss.Rule): string | undefined {
  let parent: postcss.Node["parent"] = rule.parent;
  while (parent && !(parent instanceof postcss.AtRule && parent.name === "layer")) parent = parent.parent;
  return parent instanceof postcss.AtRule ? parent.params : undefined;
}

function sixDigits(color: string): string {
  return color.length === 4 ? `#${[...color.slice(1)].map((digit) => digit + digit).join("")}` : color;
}

function mixed(over: string, share: number, ground: string): string {
  const channels = [1, 3, 5].map((at) => {
    const top = Number.parseInt(over.slice(at, at + 2), 16);
    const bottom = Number.parseInt(ground.slice(at, at + 2), 16);
    return Math.round(top * share + bottom * (1 - share)).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

function resolved(value: unknown, tokens: Record<string, string>): string {
  const [, over, share, ground] =
    /^color-mix\(in oklab, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/.exec(String(value)) ??
    /^var\((--[\w-]+)\)$/.exec(String(value)) ??
    [];
  const color = sixDigits(tokens[over]);
  return ground ? mixed(color, Number(share) / 100, sixDigits(tokens[ground])) : color;
}

function contrast(text: string, ground: string): number {
  const [light, dark] = [brandLuminance(text), brandLuminance(ground)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const compiled: Record<string, string> = {};
beforeAll(async () => {
  // Compile the real layers with a small candidate set. This exercises vendor
  // imports and reference ordering without scanning the entire application.
  for (const name of ["public", "application"]) {
    const file = path.join(process.cwd(), "styles", `${name}.css`);
    const css =
      fs
        .readFileSync(file, "utf8")
        .replace(/@import "\.\/\.generated\/[^"]+";/g, "")
        .replace(/@source "[^"]+";/g, "") +
      '\n@source inline("prose dark:prose-invert animate-spin animate-bounce animate-in animate-out w-3xs hidden xl:flex text-destructive bg-destructive border-destructive");';
    // Tailwind and the app pin different compatible PostCSS 8 minor versions.
    compiled[name] = (
      await postcss([tailwind({ optimize: true }) as unknown as AcceptedPlugin]).process(css, { from: file })
    ).css;
  }
}, 60_000);

describe("route stylesheet behavior", () => {
  it("keeps dark typography on the dark variant after loading Fumadocs", () => {
    const selectors: string[] = [];
    postcss.parse(compiled.public).walkRules((rule) => {
      if (rule.selector.includes("dark\\:prose-invert")) selectors.push(rule.toString());
    });
    expect(selectors.join("\n")).toContain(":is(.dark *)");
  });

  it("keeps branded dark documentation colors authoritative", () => {
    const colors: Record<string, string> = {};
    for (const css of [compiled.public]) {
      postcss.parse(css).walkRules((rule) => {
        if (rule.selectors.includes(".dark"))
          rule.walkDecls((declaration) => {
            colors[declaration.prop] = declaration.value;
          });
      });
    }
    expect(colors["--color-fd-primary"]).toBe("#fafafa");
    expect(colors["--color-fd-background"]).toBe("#0e0e10");
  });

  it("keeps responsive navigation utilities after base visibility rules in the same cascade layer", () => {
    for (const css of [compiled.public, compiled.application]) {
      const visibility: { selector: string; layer: string | undefined }[] = [];
      postcss.parse(css).walkRules((rule) => {
        if (![".hidden", ".xl\\:flex"].includes(rule.selector)) return;
        visibility.push({ selector: rule.selector, layer: layerOf(rule) });
      });
      expect(visibility).toEqual([
        { selector: ".hidden", layer: "utilities" },
        { selector: ".xl\\:flex", layer: "utilities" },
      ]);
    }
  });

  it.each([
    ["the start card, so that the card hides in the collapsed sidebar", "application", /\.get-started-/],
    ["the public pages, so that a utility beside one of them works", "public", /^\.mk-section$/],
  ])("keeps the classes of %s below the utilities", (_, sheet, classes) => {
    const layers = new Set<string | undefined>();
    postcss.parse(compiled[sheet]).walkRules(classes, (rule) => {
      layers.add(layerOf(rule));
    });
    expect([...layers]).toEqual(["components"]);
  });

  it("opens and closes overlays without animating a filter", () => {
    // WebKit's Skia compositor crashes on an accelerated filter animation that reaches `none`,
    // so styles/globals.css replaces tw-animate-css's enter/exit keyframes. The last rule wins.
    for (const css of [compiled.public, compiled.application]) {
      const effective = new Map<string, string[]>();
      postcss.parse(css).walkAtRules("keyframes", (rule) => {
        if (!["enter", "exit"].includes(rule.params)) return;
        const properties: string[] = [];
        rule.walkDecls((declaration) => {
          properties.push(declaration.prop);
        });
        effective.set(rule.params, properties);
      });
      expect(Object.fromEntries(effective)).toEqual({ enter: ["opacity", "transform"], exit: ["opacity", "transform"] });
    }
  });

  it.each(THEMES)("reads red text on the page, on a card and on a red tint in the $theme theme", ({ selector }) => {
    const css = compiled.application;
    const token = /^var\((--[\w-]+)\)$/.exec(declarationsOf(css, ".text-destructive").color)?.[1] ?? "";
    const values = declarationsOf(css, selector);
    const color = (name: string) => sixDigits(values[name]);
    const unreadable = ["--background", "--card"].flatMap((plane) =>
      RED_TINTS.map((share) => ({
        plane,
        share,
        contrast: contrast(color(token), mixed(color("--destructive"), share, color(plane))),
      })).filter((entry) => !(entry.contrast >= READABLE_CONTRAST)),
    );

    expect(unreadable).toEqual([]);
  });

  it.each(THEMES)("reads the words of a coloured calendar entry in the $theme theme", ({ selector }) => {
    const tokens = declarationsOf(compiled.application, selector);
    const unreadable = CHIP_COLORS.map((chip) => {
      const { backgroundColor, color } = calendarEntryColorStyle(chip);
      return { chip, contrast: contrast(resolved(color, tokens), resolved(backgroundColor, tokens)) };
    }).filter((entry) => !(entry.contrast >= READABLE_CONTRAST));

    expect(unreadable).toEqual([]);
  });

  it("keeps the signal red for fills and borders", () => {
    expect(declarationsOf(compiled.application, ".bg-destructive")["background-color"]).toBe("var(--destructive)");
    expect(declarationsOf(compiled.application, ".border-destructive")["border-color"]).toBe("var(--destructive)");
  });

  it("sets a pressed marketing chip apart from its neighbours, also under the pointer", () => {
    const resting = declarationsOf(compiled.public, ".mk-chip");
    const pressed = { color: "var(--background)", background: "var(--foreground)" };

    expect(resting.background).not.toBe(pressed.background);
    expect(declarationsOf(compiled.public, ".mk-chip[aria-pressed=true]")).toMatchObject(pressed);
    expect(declarationsOf(compiled.public, "button.mk-chip[aria-pressed=true]:hover")).toMatchObject(pressed);
  });

  it("emits animation keyframes needed by application-only utilities", () => {
    expect(compiled.application).toContain("@keyframes spin");
    expect(compiled.application).toContain("@keyframes bounce");
    expect(compiled.application).toContain(".w-3xs");
  });
});
