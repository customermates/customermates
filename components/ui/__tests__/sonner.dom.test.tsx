import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { Toaster } from "../sonner";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the notifications", () => {
  it("have a region and a closing button named in the language of the page", async () => {
    act(() => root.render(<Toaster />));
    await act(async () => {
      toast("Saved");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.querySelector("section")?.getAttribute("aria-label")).toContain("Common.ariaLabels.notifications");
    expect(document.querySelector("[data-close-button]")?.getAttribute("aria-label")).toBe("Common.actions.close");
  });

  it("keep out of the strip the assistant takes beside the page", async () => {
    act(() => root.render(<Toaster />));
    await act(async () => {
      toast("Saved");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const style = document.querySelector<HTMLElement>("[data-sonner-toaster]")?.style;
    expect(style?.getPropertyValue("--offset-right")).toContain("var(--assistant-clearance)");
    expect(style?.getPropertyValue("--mobile-offset-right")).toBe("calc(var(--viewport-gutter) + var(--safe-right))");
  });

  it("write a warning in the ordinary text colour and leave the colour of the sign alone", async () => {
    act(() => root.render(<Toaster />));
    await act(async () => {
      toast.warning("The password no longer works");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const warning = document.querySelector('[data-sonner-toast][data-type="warning"]');
    expect(warning?.classList).toContain("group/toast");
    expect(warning?.querySelector("[data-content]")?.classList).toContain(
      "group-data-[type=warning]/toast:text-popover-foreground",
    );
    expect(warning?.querySelector("[data-icon]")?.getAttribute("class") ?? "").not.toContain("text-");
  });
});
