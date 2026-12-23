import type { ReactElement } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";

import { ControlLook, THEMES } from "../helpers/control-look";

const READABLE = 4.5;
const NOTICEABLE = 3;
const GROUNDS = ["--background", "--card", "--sidebar"];

function rendered(name: string, control: ReactElement): ControlLook {
  const tag = /^<\w+[^>]*>/.exec(renderToStaticMarkup(control))?.[0] ?? "";
  const attribute = (key: string) => new RegExp(` ${key}="([^"]*)"`).exec(tag)?.[1];
  const state = attribute("data-state");
  return new ControlLook(name, attribute("class") ?? "", state ? [`data-[state=${state}]`] : []);
}

const FILLED_BUTTONS = (["default", "ink", "destructive"] as const).map((variant) =>
  rendered(`button ${variant}`, createElement(Button, { variant })),
);
const FILLED = [
  ...FILLED_BUTTONS,
  rendered("ticked box", createElement(Checkbox, { checked: true })),
  rendered("empty box", createElement(Checkbox, { checked: false })),
  rendered("switch that is on", createElement(Switch, { checked: true })),
  rendered("switch that is off", createElement(Switch, { checked: false })),
];

function below(minimum: number, measure: (theme: (typeof THEMES)[number], ground: string) => number): string[] {
  return THEMES.flatMap((theme) =>
    GROUNDS.map((ground) => ({ place: `${theme}, on ${ground}`, value: measure(theme, ground) }))
      .filter(({ value }) => value < minimum)
      .map(({ place, value }) => `${place}: ${value.toFixed(2)}:1`),
  );
}

describe("contrast of filled controls", () => {
  it.each(FILLED_BUTTONS.map((look) => [look.name, look] as const))(
    "the word on the %s can be read, also under the pointer",
    (_name, look) => {
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground))).toEqual([]);
      expect(below(READABLE, (theme, ground) => look.textContrast(theme, ground, ["hover"]))).toEqual([]);
    },
  );

  it.each(FILLED.map((look) => [look.name, look] as const))("shows where the keyboard is: %s", (_name, look) => {
    expect(below(NOTICEABLE, (theme, ground) => look.keyboardMarkContrast(theme, ground))).toEqual([]);
  });
});
