import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusFirstInvalidField } from "../focus-first-invalid-field";

let form: HTMLFormElement;
let invalid: HTMLInputElement;
let other: HTMLInputElement;
const scrollIntoView = vi.fn();

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function field(parent: Element) {
  const element = document.createElement("input");
  parent.append(element);
  return element;
}

beforeEach(() => {
  scrollIntoView.mockReset();
  form = document.createElement("form");
  document.body.append(form);
  other = field(form);
  invalid = field(form);
  invalid.setAttribute("aria-invalid", "true");
  invalid.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("the first field with a mistake", () => {
  it.each(["another field of the form", "a button outside the form", "nothing"])(
    "gets the focus when the focus is on %s",
    async (place) => {
      if (place === "another field of the form") other.focus();
      if (place === "a button outside the form") {
        const button = document.createElement("button");
        document.body.append(button);
        button.focus();
      }

      focusFirstInvalidField(form);
      await nextFrame();

      expect(document.activeElement).toBe(invalid);
      expect(scrollIntoView).toHaveBeenCalledOnce();
    },
  );

  it("comes into view without the focus while somebody writes in a field outside the form", async () => {
    const elsewhere = field(document.body);
    elsewhere.focus();

    focusFirstInvalidField(form);
    await nextFrame();

    expect(document.activeElement).toBe(elsewhere);
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });
});
