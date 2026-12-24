import type { Root } from "react-dom/client";
import type { RootStore } from "@/core/stores/root.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { toJS } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ navigationGuard: { tryNavigate: (navigate: () => void) => navigate() } }),
}));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: vi.fn() }));

import { BaseFormStore } from "@/core/base/base-form.store";
import { AppForm } from "../form-context";
import { FormInputChips } from "../form-input-chips";
import { UnsavedChangesBar } from "../unsaved-changes-bar";

class GuestsStore extends BaseFormStore<{ guests: string[] }> {
  readonly sent: string[][] = [];

  constructor() {
    super({} as RootStore, { guests: ["ada@example.com"] });
  }

  onSubmit = () => {
    this.sent.push(toJS(this.form.guests));
    return Promise.resolve();
  };
}

let host: HTMLDivElement;
let page: Root;

function open() {
  const store = new GuestsStore();
  act(() =>
    page.render(
      createElement(
        AppForm,
        { store: store as never } as Parameters<typeof AppForm>[0],
        createElement(FormInputChips, { arrayMode: true, id: "guests", label: "Guests" }),
        createElement(UnsavedChangesBar, { creating: true, store: store as never }),
      ),
    ),
  );
  const input = document.getElementById("guests") as HTMLInputElement;
  return { store, input };
}

function type(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(input: HTMLInputElement, init: KeyboardEventInit) {
  act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  page = createRoot(host);
});

afterEach(() => {
  act(() => page.unmount());
  document.body.innerHTML = "";
});

describe("FormInputChips text that is typed but not yet a chip", () => {
  it("is saved with the form when Save is pressed on the keyboard", () => {
    const { store, input } = open();
    type(input, "grace@example.com");

    press(input, { key: "Enter", ctrlKey: true });

    expect(store.sent).toEqual([["ada@example.com", "grace@example.com"]]);
    expect(input.value).toBe("");
  });

  it("becomes one chip on Enter and does not save the form", () => {
    const { store, input } = open();
    type(input, "grace@example.com");

    press(input, { key: "Enter" });

    expect(toJS(store.form.guests)).toEqual(["ada@example.com", "grace@example.com"]);
    expect(store.sent).toEqual([]);
  });
});
