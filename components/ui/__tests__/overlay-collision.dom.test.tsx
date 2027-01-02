import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import { InsideAssistantContext, trackAssistantClearance, useOverlayCollisionPadding } from "../overlay-collision";

let container: HTMLDivElement;
let root: Root;
let stop: (() => void) | undefined;

function Padding({ own }: { own?: number }) {
  return <output>{JSON.stringify(useOverlayCollisionPadding(own))}</output>;
}

const shown = () => [...container.querySelectorAll("output")].map((output) => JSON.parse(output.textContent ?? ""));

function leaveRoom(clearance: string) {
  document.documentElement.style.setProperty("--assistant-clearance", clearance);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.style.fontSize = "16px";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <>
        <Padding />

        <Padding own={24} />

        <InsideAssistantContext.Provider value={true}>
          <Padding />
        </InsideAssistantContext.Provider>
      </>,
    ),
  );
});

afterEach(() => {
  act(() => {
    stop?.();
    root.unmount();
  });
  stop = undefined;
  container.remove();
  document.documentElement.removeAttribute("style");
});

it("keeps what opens on the page off the strip beside it, and leaves Mate's own menus the whole window", () => {
  expect(shown()).toEqual([8, 24, 8]);

  leaveRoom("25.5rem");
  act(() => {
    stop = trackAssistantClearance();
  });
  expect(shown()).toEqual([{ top: 8, right: 416, bottom: 8, left: 8 }, 24, 8]);

  leaveRoom("0rem");
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
  expect(shown()).toEqual([8, 24, 8]);
});

it("gives the strip back once nobody keeps it", () => {
  leaveRoom("25.5rem");
  act(() => {
    stop = trackAssistantClearance();
  });
  act(() => stop?.());
  stop = undefined;

  expect(shown()).toEqual([8, 24, 8]);
});
