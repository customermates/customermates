import type { VariantProps } from "class-variance-authority";
import type { ReactElement } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FOCUS_ENTRY_CLASS, FOCUS_FRAME_CLASS, FOCUS_OPENER_CLASS } from "@/components/ui/focus-line";
import { FOCUS_PARTS_CLASS } from "@/components/ui/focus-parts";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";

import { ControlLook, THEMES } from "../helpers/control-look";
import { ThemeColors, contrast, over, type Color, type Theme } from "../helpers/theme-colors";
import { classCombinations, possibleTexts } from "./class-combinations";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, readSourceText, repoFiles } from "./walk";

type ButtonKind = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

const READABLE = 4.5;
const NOTICEABLE = 3;
const EDGE_OF_A_FIELD = 1.45;
const ONE_STEP = 1.05;
const BORDER_WIDTH = 1;
const GROUNDS = ["--background", "--card", "--sidebar"];
const STATES: Record<string, string[]> = {
  "under the pointer": ["hover"],
  "with keyboard focus": ["focus", "focus-visible"],
  pressed: ["hover", "active"],
  open: ["aria-expanded", "data-[state=open]"],
};
const CHOSEN = [
  [],
  ["peer-data-[state=checked]"],
  ["peer-data-[state=indeterminate]"],
  ["data-[state=checked]"],
  ["data-[state=on]"],
  ["data-[state=active]"],
  ["aria-checked"],
  ["aria-pressed"],
  ["aria-selected"],
  ["aria-current"],
];
const PRESSED_AS_A_WHOLE = "interactive-surface";
const NAMES_A_GROUND = /(?:^|:)bg-/;

const BUTTON_KINDS: Record<ButtonKind, "filled" | "light"> = {
  default: "filled",
  destructive: "filled",
  secondary: "light",
  field: "light",
  ghost: "light",
  link: "light",
  softPrimary: "light",
  softDestructive: "light",
  ghostDestructive: "light",
  destructiveOutline: "light",
};

function rendered(name: string, control: ReactElement, slot = "", always: string[] = []): ControlLook {
  const tags = renderToStaticMarkup(control).match(/<\w+[^>]*>/g) ?? [];
  const tag = tags.find((candidate) => candidate.includes(slot && ` data-slot="${slot}"`)) ?? "";
  const attribute = (key: string) => new RegExp(` ${key}="([^"]*)"`).exec(tag)?.[1];
  const state = attribute("data-state");
  return new ControlLook(name, attribute("class") ?? "", [...always, ...(state ? [`data-[state=${state}]`] : [])]);
}

const buttonsOf = (kind: "filled" | "light") =>
  (Object.keys(BUTTON_KINDS) as (keyof typeof BUTTON_KINDS)[])
    .filter((variant) => BUTTON_KINDS[variant] === kind)
    .map((variant) => rendered(`button ${variant}`, createElement(Button, { variant })));

const FILLED_BUTTONS = buttonsOf("filled");
const CONTROLS = [
  ...FILLED_BUTTONS,
  ...buttonsOf("light"),
  rendered("ticked box", createElement(Checkbox, { checked: true })),
  rendered("empty box", createElement(Checkbox, { checked: false })),
  rendered("switch that is on", createElement(Switch, { checked: true })),
  rendered("switch that is off", createElement(Switch, { checked: false })),
  rendered("toggle", createElement(Toggle, { pressed: true })),
  rendered(
    "one of several choices",
    createElement(RadioGroup, { value: "one" }, createElement(RadioGroupItem, { value: "one" })),
    "radio-group-item",
  ),
  rendered("field", createElement(Input)),
  rendered("field that can only be read", createElement(Input, { readOnly: true }), "", ["read-only"]),
  rendered("field with an error", createElement(Input, { "aria-invalid": true }), "", ["aria-invalid"]),
  rendered("field with several lines", createElement(Textarea)),
  rendered("select", createElement(Select, null, createElement(SelectTrigger))),
  rendered("select with an error", createElement(Select, null, createElement(SelectTrigger)), "", ["aria-invalid"]),
];
const SURFACES = [
  new ControlLook("entry of an open menu", FOCUS_ENTRY_CLASS, ["focus-entry"]),
  new ControlLook("entry of an open menu under the pointer", FOCUS_ENTRY_CLASS, ["focus"]),
  new ControlLook("frame around a field", FOCUS_FRAME_CLASS, ["focus-frame"]),
  new ControlLook("surface that opens as a whole", FOCUS_OPENER_CLASS, ["focus-opener"]),
  new ControlLook("control that a library draws", FOCUS_PARTS_CLASS, ["focus-part"]),
  new ControlLook("filled button that a library draws", FOCUS_PARTS_CLASS, ["focus-part-filled"]),
];

function below(minimum: number, measure: (theme: (typeof THEMES)[number], ground: string) => number): string[] {
  return THEMES.flatMap((theme) =>
    GROUNDS.map((ground) => ({ place: `${theme}, on ${ground}`, value: measure(theme, ground) }))
      .filter(({ value }) => value < minimum)
      .map(({ place, value }) => `${place}: ${value.toFixed(2)}:1`),
  );
}

const colourText = ({ red, green, blue, alpha }: Color) => `${red} ${green} ${blue} / ${alpha}`;
const isGrey = ({ red, green, blue }: Color) => Math.max(red, green, blue) - Math.min(red, green, blue) < 8;
const planesOf = (theme: Theme) => {
  const colours = new ThemeColors(theme);
  return GROUNDS.map((ground) => colourText(colours.color(ground)));
};
const PLANES: Record<Theme, string[]> = { light: planesOf("light"), dark: planesOf("dark") };
const mainColourOf = (theme: Theme) => colourText(new ThemeColors(theme).color("--primary"));
const MAIN_COLOUR: Record<Theme, string> = { light: mainColourOf("light"), dark: mainColourOf("dark") };

/** The states in which a control on a ground of its own shows a mere wash, and with it whatever lies behind the control. */
function lostGrounds(look: ControlLook): string[] {
  const loses = (theme: Theme, state: string[]) => {
    const [rest, now] = [look.ground(theme), look.ground(theme, state)];
    return rest && now && PLANES[theme].includes(colourText(rest)) && now.alpha < 1 && isGrey(now);
  };
  return Object.entries(STATES)
    .filter(([, state]) => THEMES.some((theme) => loses(theme, state)))
    .map(([name]) => `${look.name} ${name}`);
}

/** Whether a control that a wash of the main colour marks as chosen takes the ground of all others under the pointer. */
function losesItsTint(look: ControlLook): boolean {
  const strengthOfTint = (theme: Theme, state: string[]) => {
    const ground = look.ground(theme, state);
    return ground && colourText({ ...ground, alpha: 1 }) === MAIN_COLOUR[theme] ? ground.alpha : 0;
  };
  return CHOSEN.some((chosen) =>
    THEMES.some((theme) => {
      const strength = strengthOfTint(theme, chosen);
      return strength > 0 && strength < 1 && strengthOfTint(theme, [...chosen, "hover"]) === 0;
    }),
  );
}

const classNamesOf = (control: ReactElement) => /class="([^"]*)"/.exec(renderToStaticMarkup(control))?.[1] ?? "";

/** What a part brings itself before the class names of its caller. */
function ownClassNames(element: ts.JsxOpeningLikeElement | null): string[] {
  const part = element?.tagName.getText();
  if (part === "Card") return [classNamesOf(createElement(Card))];
  if (part !== "Button") return [""];

  const variant = element?.attributes.properties
    .filter(ts.isJsxAttribute)
    .find((attribute) => attribute.name.getText() === "variant")?.initializer;
  const kinds = variant ? possibleTexts(variant) : ["default"];
  return kinds.map((kind) => buttonVariants({ variant: kind as ButtonKind }));
}

/** What the class for a surface that is pressed as a whole paints. Its rule comes after those of all other classes. */
function groundOfThePressedSurface(): string {
  const [, applied = ""] =
    new RegExp(`\\.${PRESSED_AS_A_WHOLE} \\{\\s*@apply ([^;]+);`).exec(readSourceText("styles/globals.css")) ?? [];
  return applied
    .split(/\s+/)
    .filter((name) => NAMES_A_GROUND.test(name))
    .join(" ");
}

function looksIn(file: string, text?: string): ControlLook[] {
  const pressed = groundOfThePressedSurface();
  const keep = (name: string) => NAMES_A_GROUND.test(name) || name === PRESSED_AS_A_WHOLE;
  return classCombinations(file, keep, text).flatMap(({ place, classNames, element }) => {
    const last = classNames.includes(PRESSED_AS_A_WHOLE) ? pressed : "";
    return ownClassNames(element).map((own) => new ControlLook(place, `${own} ${classNames} ${last}`));
  });
}

let looks: ControlLook[] | undefined;
const looksOfTheApp = () =>
  (looks ??= repoFiles(["app", "components", "features", "ee", "core"], /\.tsx?$/)
    .filter((file) => !isTestPath(file))
    .flatMap((file) => looksIn(file)));

describe("contrast of controls", () => {
  it.each(FILLED_BUTTONS.map((look) => [look.name, look] as const))(
    "the word on the %s can be read, also under the pointer",
    (_name, look) => {
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground))).toEqual([]);
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground, ["hover"]))).toEqual([]);
    },
  );

  it("the edge of a field can be seen on every ground and is stronger than the edge of a card", () => {
    const strength = (edge: string, theme: Theme, ground: string) => {
      const colours = new ThemeColors(theme);
      const behind = colours.color(ground);
      return contrast(over(colours.color(edge), behind), behind);
    };
    const field = (theme: Theme, ground: string) => strength("--input", theme, ground);
    const card = (theme: Theme, ground: string) => strength("--border", theme, ground);
    expect(below(EDGE_OF_A_FIELD, field)).toEqual([]);
    expect(below(ONE_STEP, (theme, ground) => field(theme, ground) / card(theme, ground))).toEqual([]);
  });

  it.each(CONTROLS.map((look) => [look.name, look] as const))("shows where the keyboard is: %s", (_name, look) => {
    expect(below(NOTICEABLE, (theme, ground) => look.keyboardMarkContrast(theme, ground))).toEqual([]);
  });

  it.each([...CONTROLS, ...SURFACES].map((look) => [look.name, look] as const))(
    "shows where the keyboard is in the contrast mode of Windows, which has no shadows and draws every border: %s",
    (_name, look) => {
      expect(THEMES.filter((theme) => look.keyboardLine(theme, true) <= BORDER_WIDTH)).toEqual([]);
    },
  );

  it("recognizes a word and a mark in the colour of the button, and a ring that the contrast mode drops", () => {
    const look = new ControlLook(
      "button",
      "bg-primary text-primary focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-primary",
    );
    const everywhere = THEMES.length * GROUNDS.length;
    expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground))).toHaveLength(everywhere);
    expect(below(NOTICEABLE, (theme, ground) => look.keyboardMarkContrast(theme, ground))).toHaveLength(everywhere);
    expect(THEMES.map((theme) => look.keyboardLine(theme, true))).toEqual(THEMES.map(() => 0));
  });

  it(
    "a control with a ground of its own keeps it in every state, so nothing behind it shows through",
    () => {
      expect(looksOfTheApp().length).toBeGreaterThan(500);
      expect([...new Set(looksOfTheApp().flatMap(lostGrounds))]).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "a chosen control keeps its tint under the pointer, so it does not look like one that is not chosen",
    () => {
      const losing = looksOfTheApp().filter(losesItsTint);
      expect([...new Set(losing.map(({ name }) => name))]).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("a white control turns a little darker under the pointer, a dark one a little lighter", () => {
    const [look] = looksIn("example.tsx", 'const control = <Button variant="secondary" className="bg-secondary" />;');
    expect(look.ground("light", ["hover"])).toEqual({ red: 245, green: 245, blue: 245, alpha: 1 });
    expect(look.ground("dark", ["hover"])).toEqual({ red: 26, green: 26, blue: 29, alpha: 1 });
  });

  it("recognizes a control that loses its ground, also when the ground and the wash stand in two places", () => {
    const lost = (code: string) => looksIn("example.tsx", `const control = ${code};`).flatMap(lostGrounds);
    expect(lost('<a className="bg-card hover:bg-accent" />')).toEqual([
      "example.tsx:1 under the pointer",
      "example.tsx:1 pressed",
    ]);
    expect(lost('<a className={cn("bg-card", isOpen ? "bg-selected" : "focus:bg-accent/50")} />')).toEqual([
      "example.tsx:1 with keyboard focus",
    ]);
    expect(lost('<Card className="hover:bg-accent" />')).toHaveLength(2);
    expect(lost('<Button className="bg-background hover:bg-accent" variant="ghost" />')).toHaveLength(2);
    expect(lost('<a className="hover:bg-hover" />')).toEqual([]);
    expect(lost('<a className="bg-card hover:bg-card-hover" />')).toEqual([]);
    expect(lost('<a className="bg-card hover:bg-destructive/10" />')).toEqual([]);
    expect(lost('<a className={isOpen ? "bg-card" : "hover:bg-hover"} />')).toEqual([]);
  });

  it("recognizes a chosen control that loses its tint", () => {
    const loses = (code: string) => looksIn("example.tsx", `const control = ${code};`).some(losesItsTint);
    expect(loses('<Label className="hover:bg-card-hover peer-data-[state=checked]:bg-primary/5" />')).toBe(true);
    expect(loses('<Button className={cn(isOpen && "bg-primary/5")} variant="secondary" />')).toBe(true);
    expect(loses('<Button className={cn(isOpen && "bg-primary/5 hover:bg-primary/10")} variant="secondary" />')).toBe(
      false,
    );
    expect(loses('<Button className={cn(isOpen && "bg-primary/10 hover:bg-primary")} variant="ghost" />')).toBe(false);
    expect(loses('<a className="aria-checked:bg-primary/10 hover:bg-accent" />')).toBe(false);
  });

  it("recognizes a tint that has a name, in the same file or in another one", () => {
    const loses = (tint: string, code: string) =>
      looksIn(
        "components/data-view/filter-palette/inputs/example.tsx",
        `${code}\nconst control = <Button className={cn("w-full", ${tint})} variant="field" />;`,
      ).some(losesItsTint);
    expect(loses("isOpen && CHOSEN_CLASS", 'const CHOSEN_CLASS = "bg-primary/10";')).toBe(true);
    expect(loses("TINTS[state]", 'const TINTS = { open: "bg-primary/10", closed: "bg-muted" };')).toBe(true);
    expect(loses("tintOf(isOpen)", 'const tintOf = (on: boolean) => (on ? "bg-primary/10" : "");')).toBe(true);
    expect(loses("filterInputStateClass(true)", 'import { filterInputStateClass } from "./filter-input-state";')).toBe(
      true,
    );
    expect(
      loses("filterButtonStateClass(true)", 'import { filterButtonStateClass } from "./filter-input-state";'),
    ).toBe(false);
  });
});
