import type { Root } from "react-dom/client";
import type { ColumnPresentation } from "@/core/data-view/column-presentation.schema";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const draft = vi.hoisted(() => ({ onChange: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/data-view/use-filter-field-label", () => ({ useFilterFieldLabel: () => () => "Amount" }));
vi.mock("@/components/forms/form-context", () => ({
  useAppForm: () => ({
    getError: () => undefined,
    getValue: () => ["10"],
    isDisabled: false,
    onChange: draft.onChange,
  }),
}));

import { reasonsOfInvalidControls } from "@/tests/helpers/invalid-controls";

import { FilterInputValues } from "../inputs/filter-input-values";

const COLUMNS = [{ id: "amount", type: "number" }] as unknown as ColumnPresentation[];

let container: HTMLDivElement;
let root: Root;

function type(value: string) {
  const input = container.querySelector("input");
  if (!input) throw new Error("Expected the input for the values");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  draft.onChange.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the values of a filter", () => {
  it("say at the field why a value is not taken, and only there", () => {
    act(() => root.render(<FilterInputValues customColumns={COLUMNS} field="amount" id="value" />));

    type("many");
    expect(draft.onChange).not.toHaveBeenCalled();
    expect(reasonsOfInvalidControls(container)).toEqual(["Common.errors.invalidFilterValue"]);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it("take a value that fits", () => {
    act(() => root.render(<FilterInputValues customColumns={COLUMNS} field="amount" id="value" />));

    type("12");
    expect(draft.onChange).toHaveBeenCalledExactlyOnceWith("value", ["10", "12"]);
    expect(reasonsOfInvalidControls(container)).toEqual([]);
  });
});
