import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useLightPaper } from "../use-light-paper";

const page = document.documentElement;
let root: Root;

function Record({ prints }: { prints: boolean }) {
  useLightPaper(prints);
  return null;
}

function show(...records: boolean[]) {
  act(() => root.render(records.map((prints, index) => createElement(Record, { key: index, prints }))));
}

const announce = (event: "beforeprint" | "afterprint") => window.dispatchEvent(new Event(event));
const theme = () => ({ dark: page.classList.contains("dark"), scheme: page.style.colorScheme });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  page.className = "dark";
  page.style.colorScheme = "dark";
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  page.className = "";
  page.style.colorScheme = "";
});

describe("useLightPaper", () => {
  it("prints light and gives the screen its dark theme back, also with a drawer above a record page", () => {
    show(true, true);
    announce("beforeprint");
    expect(theme()).toEqual({ dark: false, scheme: "light" });
    announce("afterprint");
    expect(theme()).toEqual({ dark: true, scheme: "dark" });
  });

  it("gives the theme back when the record goes while it prints", () => {
    show(true);
    announce("beforeprint");
    show();
    expect(theme()).toEqual({ dark: true, scheme: "dark" });
  });

  it("leaves a light page and a page without a record alone", () => {
    show(false);
    announce("beforeprint");
    expect(theme()).toEqual({ dark: true, scheme: "dark" });
    show(true);
    page.className = "";
    announce("beforeprint");
    announce("afterprint");
    expect(theme()).toEqual({ dark: false, scheme: "dark" });
  });
});
