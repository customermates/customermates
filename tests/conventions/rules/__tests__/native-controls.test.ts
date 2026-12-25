import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { nativeControls } from "../native-controls";

const controlsIn = (markup: string) =>
  nativeControls("probe.tsx", `const view = <form>${markup}</form>;`).map(({ kind }) => kind);

describe("the controls a file writes itself", () => {
  it("are named with their file, line and tag", () => {
    const text = ["const view = (", "  <form>", '    <input name="email" />', "    <select />", "  </form>", ");"];
    expect(problemsOf(nativeControls("probe.tsx", text.join("\n")))).toEqual([
      "probe.tsx:3: <input> is written by hand, take the one from components/ui",
      "probe.tsx:4: <select> is written by hand, take the one from components/ui",
    ]);
  });

  it.each([
    ["a button", "<button>Send</button>"],
    ["a field", '<input type="email" />'],
    ["a field for a file", '<input className="hidden" type="file" />'],
    ["a field with several lines", "<textarea />"],
    ["a choice", "<select><option>One</option></select>"],
    ["a button of its own size in a corner", '<button className="absolute inset-x-0 top-0">Send</button>'],
  ])("are found in %s", (_what, markup) => {
    expect(controlsIn(markup)).toEqual(["control"]);
  });

  it.each([
    ["a part from components/ui", "<Button>Send</Button>"],
    ["a value that nobody sees", '<input name="job" type="hidden" value="1" />'],
    ["a link", '<a className="absolute inset-0" href="/">Open</a>'],
  ])("are not seen in %s", (_what, markup) => {
    expect(controlsIn(markup)).toEqual([]);
  });

  it("cover a whole surface, themselves or with the area in front of them", () => {
    expect(controlsIn('<button className="pointer-events-none absolute inset-0 z-20" />')).toEqual(["click area"]);
    expect(controlsIn('<button className={cn("absolute inset-0", EDGE)} />')).toEqual(["click area"]);
    expect(controlsIn('<button className="truncate before:absolute before:inset-0">Name</button>')).toEqual([
      "click area",
    ]);
  });

  it("are dragged", () => {
    expect(controlsIn('<button className="size-7 cursor-grab touch-none" />')).toEqual(["handle"]);
    expect(controlsIn('<button className={cn("w-3 cursor-col-resize", className)} />')).toEqual(["handle"]);
  });
});
