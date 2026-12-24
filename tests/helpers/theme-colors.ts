import { readFileSync } from "node:fs";

import postcss from "postcss";

export type Theme = "light" | "dark";
export type Color = { red: number; green: number; blue: number; alpha: number };

const STYLE_SHEET = new URL("../../styles/globals.css", import.meta.url);
const HEX = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i;
const RGB = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/;
const VARIABLE = /^var\((--[\w-]+)\)$/;
const MIX = /^color-mix\(in oklab, var\((--[\w-]+)\), var\((--[\w-]+)\) ([\d.]+)%\)$/;

function declarations(theme: Theme): Map<string, string> {
  const found = new Map<string, string>();
  postcss.parse(readFileSync(STYLE_SHEET, "utf8")).each((node) => {
    if (node.type !== "rule" && node.type !== "atrule") return;
    const applies =
      node.type === "rule"
        ? node.selectors.includes(":root") || node.selectors.includes(`.${theme}`)
        : node.name === "theme";
    if (!applies) return;
    node.each((entry) => {
      if (entry.type === "decl") found.set(entry.prop, entry.value);
    });
  });
  return found;
}

/** The colours of one theme as styles/globals.css declares them. */
export class ThemeColors {
  private readonly tokens: Map<string, string>;

  constructor(theme: Theme) {
    this.tokens = declarations(theme);
  }

  has(token: string): boolean {
    return this.tokens.has(token);
  }

  color(token: string, share = 1): Color {
    const value = this.tokens.get(token) ?? "";
    const variable = VARIABLE.exec(value)?.[1];
    if (variable) return this.color(variable, share);

    const [, ground, wash, part] = MIX.exec(value) ?? [];
    if (ground) return greyMix(this.color(ground), this.color(wash), Number(part) / 100);

    const hex = HEX.exec(value)?.slice(1);
    const [red, green, blue, percent] = hex
      ? [...hex.map((part) => parseInt(part, 16)), 100]
      : (RGB.exec(value)?.slice(1).map(Number) ?? []);
    if (percent === undefined) throw new Error(`${token} is no colour: ${value}`);
    return { red, green, blue, alpha: (percent / 100) * share };
  }
}

export function over(top: Color, ground: Color): Color {
  const mix = (above: number, below: number) => above * top.alpha + below * (1 - top.alpha);
  return {
    red: mix(top.red, ground.red),
    green: mix(top.green, ground.green),
    blue: mix(top.blue, ground.blue),
    alpha: 1,
  };
}

function light(value: number): number {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** What `color-mix(in oklab, …)` gives for two greys: there the cube root of the light is mixed, in each channel alike. */
function greyMix(ground: Color, wash: Color, part: number): Color {
  const mix = (below: number, above: number) => {
    const mixed = (Math.cbrt(light(below)) * (1 - part) + Math.cbrt(light(above)) * part) ** 3;
    return Math.round(255 * (mixed <= 0.0031308 ? mixed * 12.92 : 1.055 * mixed ** (1 / 2.4) - 0.055));
  };
  return {
    red: mix(ground.red, wash.red),
    green: mix(ground.green, wash.green),
    blue: mix(ground.blue, wash.blue),
    alpha: ground.alpha * (1 - part) + wash.alpha * part,
  };
}

function luminance({ red, green, blue }: Color): number {
  return 0.2126 * light(red) + 0.7152 * light(green) + 0.0722 * light(blue);
}

export function contrast(one: Color, two: Color): number {
  const [high, low] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}
