import type { VariantProps } from "class-variance-authority";
import type { ReactElement } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button, type buttonVariants } from "@/components/ui/button";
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

const READABLE = 4.5;
const NOTICEABLE = 3;
const BORDER_WIDTH = 1;
const GROUNDS = ["--background", "--card", "--sidebar"];

const BUTTON_KINDS: Record<NonNullable<VariantProps<typeof buttonVariants>["variant"]>, "filled" | "light"> = {
  default: "filled",
  ink: "filled",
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

describe("contrast of controls", () => {
  it.each(FILLED_BUTTONS.map((look) => [look.name, look] as const))(
    "the word on the %s can be read, also under the pointer",
    (_name, look) => {
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground))).toEqual([]);
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground, ["hover"]))).toEqual([]);
    },
  );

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
});
