import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));

import { ConfirmDialog } from "../confirm-dialog";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function render(props: Partial<Parameters<typeof ConfirmDialog>[0]>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(ConfirmDialog, {
        anchorScope: "confirm",
        description: "Are you sure?",
        open: true,
        title: "Delete",
        onCancel: vi.fn(),
        ...props,
      }),
    ),
  );
}

const nativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

function typeInto(input: HTMLInputElement | null, value: string) {
  act(() => {
    if (input) nativeInputValue?.set?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function confirmButton() {
  return document.getElementById("confirm") as HTMLButtonElement | null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
});

describe("ConfirmDialog", () => {
  it("shows only Close for a blocker without a confirm action", () => {
    const onCancel = vi.fn();
    render({ onCancel, children: createElement("p", { id: "blocker" }, "Used by a calculation") });
    expect(confirmButton()).toBeNull();
    expect(document.getElementById("blocker")).not.toBeNull();
    const close = document.getElementById("confirm-cancel");
    expect(close?.textContent).toBe("Common.actions.close");
    act(() => close?.click());
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("enables a typed-name confirmation only once the name matches", () => {
    const onConfirm = vi.fn();
    render({ onConfirm, confirmationText: "Deals", confirmLabel: "Delete permanently" });
    expect(confirmButton()?.disabled).toBe(true);
    const input = document.querySelector<HTMLInputElement>("[data-slot='confirm-dialog-confirmation']");
    typeInto(input, " Deals ");
    expect(confirmButton()?.disabled).toBe(false);
  });

  it("takes no second yes while it closes", () => {
    const onConfirm = vi.fn();
    let animationName = "fade-in";
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
      Object.assign(Object.create(computed(element)) as CSSStyleDeclaration, { animationName }),
    );
    render({ onConfirm });
    animationName = "fade-out";
    act(() =>
      root?.render(
        createElement(ConfirmDialog, {
          anchorScope: "confirm",
          description: "Are you sure?",
          open: false,
          title: "Delete",
          onConfirm,
        }),
      ),
    );

    const fading = confirmButton();
    vi.restoreAllMocks();
    expect(fading).not.toBeNull();
    act(() => fading?.click());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("starts every opening with an empty typed-name confirmation", () => {
    const props = {
      anchorScope: "confirm",
      confirmationText: "Deals",
      description: "Are you sure?",
      title: "Delete",
      onCancel: vi.fn(),
      onConfirm: vi.fn(),
    };
    render({ ...props });
    const input = () => document.querySelector<HTMLInputElement>("[data-slot='confirm-dialog-confirmation']");
    typeInto(input(), "Deals");
    expect(confirmButton()?.disabled).toBe(false);
    act(() => root?.render(createElement(ConfirmDialog, { ...props, open: false })));
    act(() => root?.render(createElement(ConfirmDialog, { ...props, open: true })));
    expect(input()?.value).toBe("");
    expect(confirmButton()?.disabled).toBe(true);
  });

  it("keeps the dialog busy until an async confirmation settles", async () => {
    let finish!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render({ onConfirm, confirmLabel: "Delete" });
    act(() => confirmButton()?.click());
    await vi.waitFor(() => expect(confirmButton()?.disabled).toBe(true));
    expect(confirmButton()?.getAttribute("aria-busy")).toBe("true");
    act(() => confirmButton()?.click());
    expect(onConfirm).toHaveBeenCalledOnce();
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(confirmButton()?.disabled).toBe(false);
  });

  it("keeps the cursor in the typed name while the confirmation runs", async () => {
    render({ onConfirm: () => new Promise(() => {}), confirmationText: "Deals" });
    const input = document.querySelector<HTMLInputElement>("[data-slot='confirm-dialog-confirmation']");
    typeInto(input, "Deals");
    act(() => confirmButton()?.click());
    await vi.waitFor(() => expect(confirmButton()?.disabled).toBe(true));
    expect(input?.disabled).toBe(false);
    expect(input?.readOnly).toBe(true);
  });

  it("blocks the page without a way to dismiss it when there is no cancel action", () => {
    const onConfirm = vi.fn();
    render({ onCancel: undefined, onConfirm, confirmLabel: "Reload" });
    expect(document.getElementById("confirm-cancel")).toBeNull();
    const dialog = document.querySelector<HTMLElement>("[data-slot='confirm-dialog']");
    act(() => {
      dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector("[data-slot='confirm-dialog']")).not.toBeNull();
    act(() => confirmButton()?.click());
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("moves focus into the dialog onto its action when there is no cancel action", () => {
    const outside = document.createElement("input");
    document.body.append(outside);
    outside.focus();
    render({ onCancel: undefined, onConfirm: vi.fn(), confirmLabel: "Reload" });
    expect(document.activeElement).toBe(confirmButton());
  });

  it("keeps the first focus on cancel when the dialog can be cancelled", () => {
    render({ onConfirm: vi.fn(), confirmLabel: "Delete" });
    expect(document.activeElement).toBe(document.getElementById("confirm-cancel"));
  });
});
