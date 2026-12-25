import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

import { DemoSignupButton } from "../demo-signup-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("demo sign-up button", () => {
  it("says above the button that nothing is saved in the shared demo", () => {
    act(() => root.render(<DemoSignupButton />));

    expect(container.textContent).toBe("DemoSignup.noteDemoSignup.cta");
    expect(container.querySelector("[data-demo-signup]")?.getAttribute("href")).toContain("customermates.com");
  });
});
