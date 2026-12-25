import { act, createElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useClientReady } from "../use-client-ready";

const answers: boolean[] = [];
let root: Root | undefined;

function Probe() {
  answers.push(useClientReady());
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  answers.length = 0;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

describe("useClientReady", () => {
  it("answers no on the server and while the browser takes over the page, then yes", () => {
    renderToString(createElement(Probe));
    expect(answers).toEqual([false]);

    answers.length = 0;
    act(() => {
      root = hydrateRoot(document.createElement("div"), createElement(Probe));
    });
    expect(answers).toEqual([false, true]);
  });

  it("answers yes from the first drawing on after a step inside the app", () => {
    act(() => {
      root = createRoot(document.createElement("div"));
      root.render(createElement(Probe));
    });
    expect(answers).toEqual([true]);
  });
});
