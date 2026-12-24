import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/responsive-overlay", () => ({
  ResponsiveOverlay: ({ children }: { children: ReactNode }) => children,
}));

import { ViewMetaOverlay } from "../view-meta-overlay";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the name of a view", () => {
  it("says at the field that it is missing, in the words of the page, and saves nothing", () => {
    const onSubmit = vi.fn();
    act(() =>
      root.render(
        createElement(ViewMetaOverlay, {
          mode: "create",
          name: "",
          open: true,
          trigger: null,
          onChange: vi.fn(),
          onOpenChange: vi.fn(),
          onSubmit,
        }),
      ),
    );

    act(() => host.querySelector("form")?.requestSubmit());

    expect(host.querySelector("#view-editor-name-error")?.textContent).toBe("DataView.views.nameRequired");
    expect(host.querySelector("#view-editor-name")?.getAttribute("aria-invalid")).toBe("true");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
