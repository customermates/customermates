import { ThemeColors, contrast, over, type Color, type Theme } from "./theme-colors";

type ClassName = { conditions: string[]; utility: string };
type Painted = "bg" | "text" | "border" | "ring" | "outline";

const COLOURS: Record<Theme, ThemeColors> = { light: new ThemeColors("light"), dark: new ThemeColors("dark") };
const PARTS = /(?:\[[^\]]*\]|\([^)]*\)|[^:[(])+/g;
const COLOUR_UTILITY = /^(bg|text|border|ring|outline)-([a-z][\w-]*)(?:\/(\d+))?$/;
const WIDTHS: Record<"border" | "ring" | "outline", RegExp> = {
  border: /^border(?:-(\d+))?$/,
  ring: /^ring(?:-(?:\[)?(\d+)(?:px\])?)?$/,
  outline: /^outline(?:-(\d+))?$/,
};
const LINE_STYLE = /^outline-(solid|none|hidden)$/;
const LINE_INSIDE = /^-outline-offset-\d+$/;
const STATE_OF_ANOTHER = /^(?:peer|group)-/;
const ATTRIBUTE = /^(?:aria|data)-/;
const KEYBOARD = ["focus-visible"];

/** Among equals the style sheet ends with what counts: a neighbour or parent, then pointer and keyboard, then attributes. */
function strengthOf(condition: string): number {
  if (STATE_OF_ANOTHER.test(condition)) return 0.9;
  return ATTRIBUTE.test(condition) ? 1.1 : 1;
}

export const THEMES = Object.keys(COLOURS) as Theme[];

/** What a control looks like in a theme and a state, read from its class names and the colour tokens. */
export class ControlLook {
  private readonly classes: ClassName[];

  constructor(
    readonly name: string,
    classNames: string,
    private readonly always: string[] = [],
  ) {
    this.classes = classNames
      .split(/\s+/)
      .filter(Boolean)
      .map((className) => {
        const parts = className.match(PARTS) ?? [];
        return { conditions: parts.slice(0, -1), utility: parts.at(-1) ?? "" };
      });
  }

  /** The colour the control paints itself. Null: it lies on the surface under it. */
  ground(theme: Theme, state: string[] = []): Color | null {
    return this.paint("bg", theme, state);
  }

  textContrast(theme: Theme, ground: string, state: string[] = []): number {
    const fill = this.fill(theme, ground, state);
    const text = this.paint("text", theme, state) ?? COLOURS[theme].color("--foreground");
    return contrast(over(text, fill), fill);
  }

  /** How much the strongest keyboard mark differs from the same place without it. */
  keyboardMarkContrast(theme: Theme, ground: string): number {
    const page = COLOURS[theme].color(ground);
    const fill = this.fill(theme, ground, []);
    const line = this.keyboardLine(theme) > 0;
    const ring = this.width("ring", theme) > 0;
    return Math.max(
      line ? this.difference("outline", theme, this.has(LINE_INSIDE, theme) ? this.edge(theme, fill) : page) : 1,
      ring ? this.difference("ring", theme, this.has(/^ring-inset$/, theme) ? fill : page) : 1,
      this.width("border", theme) > 0 ? this.borderChange(theme, fill) : 1,
    );
  }

  /** The width of the line the keyboard draws, in pixels. The contrast mode of Windows drops every ring, a line stays. */
  keyboardLine(theme: Theme, contrastMode = false): number {
    const state = contrastMode ? [...KEYBOARD, "forced-colors"] : KEYBOARD;
    const style = this.strongest(theme, state, (utility) => LINE_STYLE.exec(utility)?.[1] ?? null);
    return style === "solid" ? this.width("outline", theme, state) : 0;
  }

  private fill(theme: Theme, ground: string, state: string[]): Color {
    const page = COLOURS[theme].color(ground);
    const wash = this.paint("bg", theme, state);
    return wash ? over(wash, page) : page;
  }

  private edge(theme: Theme, fill: Color): Color {
    const border = this.width("border", theme) > 0 ? this.paint("border", theme, []) : null;
    return border ? over(border, fill) : fill;
  }

  private borderChange(theme: Theme, fill: Color): number {
    const [before, after] = [[], KEYBOARD].map((state) => this.paint("border", theme, state));
    return before && after ? contrast(over(after, fill), over(before, fill)) : 1;
  }

  private difference(kind: Painted, theme: Theme, under: Color): number {
    const colour = this.paint(kind, theme, KEYBOARD);
    return colour ? contrast(over(colour, under), under) : 1;
  }

  private has(utility: RegExp, theme: Theme): boolean {
    return this.matching(theme, KEYBOARD).some((entry) => utility.test(entry.utility));
  }

  private width(kind: keyof typeof WIDTHS, theme: Theme, state = KEYBOARD): number {
    const found = this.strongest(theme, state, (utility) => WIDTHS[kind].exec(utility));
    return found ? Number(found[1] ?? 1) : 0;
  }

  private paint(kind: Painted, theme: Theme, state: string[]): Color | null {
    return this.strongest(theme, state, (utility) => {
      const [, property, name, share] = COLOUR_UTILITY.exec(utility) ?? [];
      const token = `--color-${name}`;
      if (property !== kind || !COLOURS[theme].has(token)) return null;
      return COLOURS[theme].color(token, share ? Number(share) / 100 : 1);
    });
  }

  private matching(theme: Theme, state: string[]): ClassName[] {
    const conditions = [theme, ...this.always, ...state];
    return this.classes.filter((entry) => entry.conditions.every((condition) => conditions.includes(condition)));
  }

  private strongest<Value>(theme: Theme, state: string[], read: (utility: string) => Value | null): Value | null {
    let winner: { value: Value; strength: number } | null = null;
    for (const { conditions, utility } of this.matching(theme, state)) {
      const value = read(utility);
      const strength = conditions.reduce((sum, condition) => sum + strengthOf(condition), 0);
      if (value && strength >= (winner?.strength ?? 0)) winner = { value, strength };
    }
    return winner?.value ?? null;
  }
}
