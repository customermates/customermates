import { describe, expect, it } from "vitest";

import { unlinkedInvalidControls } from "../field-error-association";
import { problemsOf } from "../finding";

const found = (text: string) => unlinkedInvalidControls("probe.tsx", text).length;

describe("a control that says it is wrong", () => {
  it("is named with its file, line and tag when it leaves out why", () => {
    const text = ["const view = (", "  <form>", '    <Input aria-invalid={true} id="x" />', "  </form>", ");"];
    expect(problemsOf(unlinkedInvalidControls("probe.tsx", text.join("\n")))).toEqual([
      "probe.tsx:3: <Input> says that it is wrong and not why, name the text of the error in aria-describedby",
    ]);
  });

  it.each([
    ["an element around others", "const view = <div aria-invalid={wrong}><button>Send</button></div>;"],
    ["what a spread adds in one case", 'const view = <div {...(wrong ? { "aria-invalid": true } : {})} />;'],
    ["a spread from elsewhere, which may not say it either", "const view = <Input {...field} aria-invalid />;"],
    ["the attributes handed to an editor", 'const editor = { attributes: { "aria-invalid": "true", id } };'],
    ["attributes that a condition adds", 'const all = { ...(wrong && { "aria-invalid": "true" }), id };'],
  ])("is found once in %s", (_what, text) => {
    expect(found(text)).toBe(1);
  });

  it.each([
    ["a control with its reason", 'const view = <Input aria-describedby="x-error" aria-invalid={true} />;'],
    ["a reason that is not always there", "const view = <Input aria-describedby={by} aria-invalid={wrong} />;"],
    [
      "attributes that conditions add one by one",
      'const all = { ...(wrong ? { "aria-invalid": "true" } : {}), ...(by ? { "aria-describedby": by } : {}) };',
    ],
    ["a look for wrong controls", 'const look = <input className="aria-invalid:border-destructive" />;'],
  ])("is not seen in %s", (_what, text) => {
    expect(found(text)).toBe(0);
  });
});
