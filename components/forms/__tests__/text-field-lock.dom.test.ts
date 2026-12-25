import type { ComponentType } from "react";
import type { Root } from "react-dom/client";

import { observable, runInAction } from "mobx";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatCanonicalDecimal,
  formatLocalizedNumber,
  parseLocalizedNumber,
  parseLocalizedNumberToCanonical,
} from "@/core/utils/localized-number";

const form = vi.hoisted(() => ({ current: null as unknown }));
const intlStore = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../form-context", () => ({ useAppForm: () => form.current }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ intlStore: intlStore.current }) }));

import { FormAccentColor } from "../form-accent-color";
import { FormDecimalInput } from "../form-decimal-input";
import { FormInput } from "../form-input";
import { FormInputChips } from "../form-input-chips";
import { FormNumberInput } from "../form-number-input";
import { FormTextarea } from "../form-textarea";

const FIELDS: [string, unknown, unknown][] = [
  ["a line of text", FormInput, "Call back on Monday"],
  ["a longer text", FormTextarea, "Call back on Monday"],
  ["a number", FormNumberInput, 1200],
  ["an amount", FormDecimalInput, "1200.50"],
  ["a list of addresses", FormInputChips, "ada@example.com,grace@example.com"],
];
const LONG_TEXT = "A long customer note that takes more lines than the field shows. ".repeat(10);

let root: Root;
let host: HTMLDivElement;
let store: { value: unknown; isLoading: boolean; isReadOnly: boolean };

const lock = (saving: boolean) =>
  act(() =>
    runInAction(() => {
      store.isLoading = saving;
    }),
  );

const readAgain = (reading: boolean) =>
  act(() =>
    runInAction(() => {
      store.isReadOnly = reading;
    }),
  );

const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });

function render(component: unknown, value: unknown, props: Record<string, unknown> = {}) {
  runInAction(() => {
    store.value = value;
  });
  act(() =>
    root.render(
      createElement(component as ComponentType<Record<string, unknown>>, { id: "field", label: "Field", ...props }),
    ),
  );
}

function field() {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  if (!element) throw new Error("The field is missing");
  return element;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  store = observable({ value: undefined as unknown, isLoading: false, isReadOnly: false });
  form.current = {
    getValue: () => store.value,
    getError: () => undefined,
    onChange: (_id: string, value: unknown) =>
      runInAction(() => {
        store.value = value;
      }),
    get isLoading() {
      return store.isLoading;
    },
    get isReadOnly() {
      return store.isReadOnly;
    },
  };
  intlStore.current = {
    formatNumber: (value: number | undefined) => formatLocalizedNumber(value, "en-US", { maximumFractionDigits: 2 }),
    formatNumberForEditing: (value: number | undefined) =>
      formatLocalizedNumber(value, "en-US", { maximumFractionDigits: 20, useGrouping: false }),
    parseNumber: (value: string) => parseLocalizedNumber(value, "en-US"),
    formatDecimalForEditing: (value: string) => formatCanonicalDecimal(value, "en-US", { useGrouping: false }),
    parseNumberToCanonical: (value: string) => parseLocalizedNumberToCanonical(value, "en-US"),
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("text fields while their form is saved", () => {
  it.each(FIELDS)("keep the cursor in %s and take no letters", (_name, component, value) => {
    render(component, value);
    act(() => field().focus());
    const before = field();

    lock(true);

    expect(field()).toBe(before);
    expect(field().disabled).toBe(false);
    expect(field().readOnly).toBe(true);
    expect(document.activeElement).toBe(before);

    lock(false);

    expect(field().readOnly).toBe(false);
    expect(document.activeElement).toBe(before);
  });

  it.each(FIELDS)("close the on-screen keyboard of a phone in %s as before", (_name, component, value) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(component, value);

    lock(true);

    expect(field().disabled).toBe(true);
    expect(field().readOnly).toBe(false);

    lock(false);

    expect(field().disabled).toBe(false);
  });

  it("keep the cursor in the code of a colour, and the picker beside it takes nothing", () => {
    render(FormAccentColor, "#112233", { editable: true, idPrefix: "field" });
    act(() => field().focus());
    lock(true);

    expect(field().disabled).toBe(false);
    expect(field().readOnly).toBe(true);
    expect(host.querySelector<HTMLInputElement>("#field-picker")?.disabled).toBe(true);
    expect(document.activeElement).toBe(field());

    lock(false);
    expect(field().readOnly).toBe(false);

    render(FormAccentColor, "#112233", { editable: false, idPrefix: "field" });
    expect(field().readOnly).toBe(true);
  });

  it.each(FIELDS)("stay locked in %s when the field itself is locked", (_name, component, value) => {
    render(component, value, { disabled: true });
    expect(field().disabled).toBe(true);
    lock(true);
    lock(false);
    expect(field().disabled).toBe(true);
  });

  it("keep a long text open that somebody is writing, until the saved record has been read again", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(80);
    render(FormTextarea, LONG_TEXT, { collapsible: true });
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="RecordModel.editValue"]')?.click());
    const editor = field();
    expect(document.activeElement).toBe(editor);

    lock(true);

    expect(field()).toBe(editor);
    expect(editor.readOnly).toBe(true);
    expect(document.activeElement).toBe(editor);

    readAgain(true);
    lock(false);

    expect(field()).toBe(editor);
    expect(editor.readOnly).toBe(true);
    expect(document.activeElement).toBe(editor);

    readAgain(false);

    expect(editor.readOnly).toBe(false);
    expect(document.activeElement).toBe(editor);
  });

  it.each([
    ["a number", FormNumberInput, 1200, 1000, "1,000"],
    ["an amount", FormDecimalInput, "1200.50", "1000", "1000"],
  ])("keep %s as the server has stored it when its field is left", (_name, component, value, stored, shown) => {
    render(component, value);
    act(() => field().focus());
    lock(true);
    act(() =>
      runInAction(() => {
        store.value = stored;
      }),
    );
    lock(false);

    act(() => field().blur());

    expect(store.value).toEqual(stored);
    expect(field().value).toBe(shown);
  });

  it.each([
    ["1250.5", 1250.5, "1,250.5"],
    ["a dozen", undefined, ""],
  ])("write out the number of %s when the field is left", (typed, stored, shown) => {
    render(FormNumberInput, 1200);
    act(() => field().focus());
    type(typed);
    expect(field().value).toBe(typed);

    act(() => field().blur());

    expect(store.value).toBe(stored);
    expect(field().value).toBe(shown);
  });

  it.each([
    ["a number", FormNumberInput, 1200, "1200", 13],
    ["an amount", FormDecimalInput, "1200.50", "1200.50", "13"],
  ])("leave %s as it is typed when its field was entered during the save", (_name, component, value, shown, typed) => {
    render(component, value);
    lock(true);
    act(() => field().focus());
    expect(field().value).toBe(shown);

    lock(false);
    type("13.");

    expect(field().value).toBe("13.");
    expect(store.value).toEqual(typed);
  });
});
