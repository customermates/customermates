import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, fitWrappedTooltip } from "../tooltip";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(() => {
  document.body.innerHTML = "";
});

const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
const pageAtRest = async () => {
  for (let frame = 0; frame < 3; frame += 1) await nextFrame();
};
const shownTexts = () =>
  [...document.querySelectorAll('[data-slot="tooltip-content"]')].map((content) => content.firstChild?.textContent);

describe("TooltipContent", () => {
  it.each([true, false])("respects keyboard focus on a nested control: %s", async (keyboardFocus) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          Tooltip,
          null,
          createElement(
            TooltipTrigger,
            { asChild: true },
            createElement("span", null, createElement("button", { id: "nested-control" }, "Related record")),
          ),
          createElement(TooltipContent, null, "Full related record name"),
        ),
      );
    });
    const control = document.getElementById("nested-control");
    if (!control?.parentElement) throw new Error("Nested tooltip fixture is missing");
    vi.spyOn(control, "matches").mockReturnValue(keyboardFocus);
    vi.spyOn(control.parentElement, "matches").mockReturnValue(false);
    act(() => control.focus());
    await pageAtRest();
    expect(document.querySelector('[data-slot="tooltip-content"]') !== null).toBe(keyboardFocus);
    act(() => root.unmount());
  });

  it.each([true, false])("opens the innermost available tooltip on keyboard focus: %s", async (innerHasContent) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          Tooltip,
          null,
          createElement(
            TooltipTrigger,
            { asChild: true },
            createElement(
              "span",
              null,
              createElement(
                Tooltip,
                null,
                createElement(TooltipTrigger, { id: "nested-tooltip" }, "Related record"),
                innerHasContent && createElement(TooltipContent, null, "Inner name"),
              ),
            ),
          ),
          createElement(TooltipContent, null, "Outer name"),
        ),
      );
    });
    const control = document.getElementById("nested-tooltip");
    if (!control) throw new Error("Nested tooltip fixture is missing");
    vi.spyOn(control, "matches").mockReturnValue(true);
    act(() => control.focus());
    await pageAtRest();
    const contents = shownTexts();
    act(() => root.unmount());
    expect(contents).toEqual([innerHasContent ? "Inner name" : "Outer name"]);
  });

  describe("on the way of the keyboard through the page", () => {
    function renderControls(...names: string[]) {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      act(() => {
        root.render(
          names.map((name) =>
            createElement(
              Tooltip,
              { key: name },
              createElement(TooltipTrigger, { id: name }, "Related record"),
              createElement(TooltipContent, null, name),
            ),
          ),
        );
      });
      const controls = names.map((name) => {
        const control = document.getElementById(name);
        if (!control) throw new Error("Tooltip fixture is missing");
        vi.spyOn(control, "matches").mockReturnValue(true);
        return control;
      });
      return { controls, unmount: () => act(() => root.unmount()) };
    }
    const scroll = (target: Node = document) => act(() => void target.dispatchEvent(new Event("scroll")));

    it.each([0, 1, 2])(
      "shows although the page scrolls to the control %i frames after the focus, and closes on the next scroll",
      async (late) => {
        const { controls, unmount } = renderControls("below the fold");

        act(() => controls[0].focus());
        for (let frame = 0; frame < late; frame += 1) await nextFrame();
        scroll();
        await pageAtRest();
        expect(shownTexts()).toEqual(["below the fold"]);

        scroll();
        expect(shownTexts()).toEqual([]);
        unmount();
      },
    );

    it("waits until a longer way to the control has come to its end", async () => {
      const { controls, unmount } = renderControls("far below the fold");

      act(() => controls[0].focus());
      for (let frame = 0; frame < 10; frame += 1) {
        scroll();
        await nextFrame();
      }
      expect(shownTexts()).toEqual([]);

      await pageAtRest();
      expect(shownTexts()).toEqual(["far below the fold"]);
      unmount();
    });

    it("does not wait for something else that scrolls", async () => {
      const { controls, unmount } = renderControls("in view");
      const elsewhere = document.body.appendChild(document.createElement("div"));

      act(() => controls[0].focus());
      for (let frame = 0; frame < 3; frame += 1) {
        scroll(elsewhere);
        await nextFrame();
      }
      expect(shownTexts()).toEqual(["in view"]);
      unmount();
    });

    it("shows nothing for a control that the focus has already left again", async () => {
      const { controls, unmount } = renderControls("passed", "reached");

      act(() => {
        for (const control of controls) control.focus();
      });
      await pageAtRest();
      expect(shownTexts()).toEqual(["reached"]);
      unmount();
    });
  });

  it("never takes pointer events from the control it describes", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(
            Tooltip,
            { open: true },
            createElement(TooltipTrigger, { asChild: true }, createElement("a", { href: "/en/inbox" }, "Go to inbox")),
            createElement(TooltipContent, null, "Go to inbox"),
          ),
        ),
      );
    });

    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content).not.toBeNull();
    expect(content?.classList.contains("pointer-events-none")).toBe(true);
    for (const element of content?.querySelectorAll("*") ?? [])
      expect(element.classList.contains("pointer-events-auto")).toBe(false);
    act(() => root.unmount());
  });

  it("closes without an exit animation and keeps no motion under reduced motion", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(
            Tooltip,
            { open: true },
            createElement(TooltipTrigger, null, "Edit field"),
            createElement(TooltipContent, null, "Edit field"),
          ),
        ),
      );
    });

    const classes = document.querySelector('[data-slot="tooltip-content"]')?.className ?? "";
    expect(classes).not.toMatch(/animate-out|fade-out|zoom-out/);
    expect(classes).toContain("motion-reduce:animate-none");
    expect(classes.split(" ")).not.toContain("light");
    expect(classes).toContain("border-border");
    expect(classes).toContain("bg-tooltip");
    expect(classes).toContain("text-tooltip-foreground");
    act(() => root.unmount());
  });

  it("opens only the innermost tooltip when triggers are nested", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(
            Tooltip,
            null,
            createElement(
              TooltipTrigger,
              { asChild: true },
              createElement(
                "span",
                null,
                "Assigned to ",
                createElement(
                  Tooltip,
                  null,
                  createElement(TooltipTrigger, { asChild: true }, createElement("span", { id: "avatar" }, "BA")),
                  createElement(TooltipContent, null, "Browser Administrator"),
                ),
              ),
            ),
            createElement(TooltipContent, null, "Assigned to"),
          ),
        ),
      );
    });

    await act(async () => {
      document.getElementById("avatar")?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(
      [...document.querySelectorAll('[data-slot="tooltip-content"]')].map((content) => content.firstChild?.textContent),
    ).toEqual(["Browser Administrator"]);
    act(() => root.unmount());
  });

  it("stays closed for a control that comes up under a pointer at rest, and opens once the pointer moves", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement("p", { id: "page" }, "Deals"),
          createElement(
            Tooltip,
            null,
            createElement(TooltipTrigger, { id: "close" }, "x"),
            createElement(TooltipContent, null, "Close"),
          ),
        ),
      );
    });
    const pointerAt = (id: string, clientX: number) =>
      act(async () => {
        document
          .getElementById(id)
          ?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX, clientY: 20 }));
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

    await pointerAt("page", 40);
    await pointerAt("close", 40);
    expect(shownTexts()).toEqual([]);

    await pointerAt("close", 41);
    expect(shownTexts()).toEqual(["Close"]);
    act(() => root.unmount());
  });

  it("opens the outer tooltip when the nested trigger has nothing to show", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(
            Tooltip,
            null,
            createElement(
              TooltipTrigger,
              { asChild: true },
              createElement(
                "span",
                null,
                createElement(
                  Tooltip,
                  null,
                  createElement(TooltipTrigger, { asChild: true }, createElement("span", { id: "chip" }, "Unverified")),
                ),
              ),
            ),
            createElement(TooltipContent, null, "Not verified yet"),
          ),
        ),
      );
    });

    await act(async () => {
      document.getElementById("chip")?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(
      [...document.querySelectorAll('[data-slot="tooltip-content"]')].map((content) => content.firstChild?.textContent),
    ).toEqual(["Not verified yet"]);
    act(() => root.unmount());
  });
});

describe("fitWrappedTooltip", () => {
  function rect(left: number, top: number, width: number, height = 16) {
    return new DOMRect(left, top, width, height);
  }

  function tooltip(lines: DOMRect[], textHeight: number) {
    const content = document.createElement("div");
    content.style.lineHeight = "16px";
    content.style.paddingLeft = "10px";
    content.style.paddingRight = "10px";
    const text = document.createElement("span");
    text.textContent = "Calculated: largest Discount % among linked Line items";
    content.append(text);
    document.body.append(content);
    vi.spyOn(content, "getBoundingClientRect").mockReturnValue(rect(0, 0, 320, textHeight));
    vi.spyOn(text, "getBoundingClientRect").mockReturnValue(rect(10, 0, 300, textHeight));
    Object.assign(Range.prototype, { getClientRects: () => lines });
    return content;
  }

  it("shrinks a wrapped tooltip to its longest line plus padding", () => {
    const content = tooltip([rect(10, 0, 120), rect(130, 0, 60), rect(10, 16, 170)], 32);
    fitWrappedTooltip(content, content.firstElementChild as HTMLElement);
    const width = Number.parseFloat(content.style.width);
    expect(Math.abs(width - (180 + 20))).toBeLessThanOrEqual(8);
  });

  it("measures the text at full size while the tooltip still grows into view", () => {
    const content = tooltip([rect(9.5, 0, 171), rect(9.5, 15.2, 161.5)], 30.4);
    content.style.width = "320px";
    vi.spyOn(content, "getBoundingClientRect").mockReturnValue(rect(0, 0, 304, 30.4));
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      width: "320px",
      lineHeight: "16px",
      paddingLeft: "10px",
      paddingRight: "10px",
    } as CSSStyleDeclaration);
    fitWrappedTooltip(content, content.firstElementChild as HTMLElement);
    vi.mocked(window.getComputedStyle).mockRestore();
    expect(Number.parseFloat(content.style.width)).toBeGreaterThanOrEqual(200);
  });

  it("leaves a single-line tooltip at its natural width", () => {
    const content = tooltip([rect(10, 0, 200)], 16);
    fitWrappedTooltip(content, content.firstElementChild as HTMLElement);
    expect(content.style.width).toBe("");
  });
});
