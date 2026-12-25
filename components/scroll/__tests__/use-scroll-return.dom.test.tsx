import type { Root } from "react-dom/client";

import { act, useCallback, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useScrollReturn } from "../use-scroll-return";

let host: HTMLDivElement;
let root: Root;

function List() {
  const list = useRef<HTMLDivElement>(null);
  const { returnToAnchor } = useScrollReturn({
    direction: "top",
    getScrollElement: useCallback(() => list.current, []),
  });
  return (
    <>
      <div ref={list} data-list="" tabIndex={-1} />

      <button type="button" onClick={returnToAnchor}>
        Back to the top
      </button>

      <input />
    </>
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<List />));
  const list = host.querySelector<HTMLElement>("[data-list]");
  if (list) list.scrollTo = () => undefined;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it.each([
  { name: "moves the focus to the list", goesOn: false },
  { name: "leaves somebody alone who has gone on to a field", goesOn: true },
])("$name", async ({ goesOn }) => {
  const button = host.querySelector("button");
  const field = host.querySelector("input");
  await act(async () => {
    button?.focus();
    button?.click();
    if (goesOn) field?.focus();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  expect(document.activeElement).toBe(goesOn ? field : host.querySelector("[data-list]"));
});
