import type { Root } from "react-dom/client";
import type { AppLocale } from "@/i18n/locale-registry";
import type { AutomationBuilderField } from "../components/automation-builder-model";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IntlStore } from "@/core/stores/intl.store";

const harness = vi.hoisted(() => ({ intlStore: null as unknown }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ intlStore: harness.intlStore }) }));

import { ValueInput } from "../components/automation-builder-fields";
import { scalarFor } from "../components/automation-draft";

const AMOUNT: AutomationBuilderField = {
  id: "amount",
  label: "Amount",
  valueType: "currency",
  writable: true,
  multiple: false,
  currency: "EUR",
  options: [],
};

let container: HTMLDivElement;
let root: Root;

function render(locale: AppLocale, value: string, onChange = vi.fn()) {
  harness.intlStore = new IntlStore({ userStore: { user: null }, localeStore: { locale } } as never);
  act(() => root.render(<ValueInput field={AMOUNT} label="Value" value={value} onChange={onChange} />));
  const input = container.querySelector("input");
  if (!input) throw new Error("The value input did not render.");
  return { input, onChange };
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("automation amount value", () => {
  it.each([
    ["de", "12.500", "12500"],
    ["de", "1.234,50", "1234.50"],
    ["en", "12,500", "12500"],
  ] as const)("saves what a %s user types as %s with the value %s", (locale, typed, value) => {
    const { input, onChange } = render(locale, "");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, typed);
    act(() => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saved = onChange.mock.lastCall?.[0] as string;
    expect(scalarFor(AMOUNT, saved)).toEqual({ kind: "decimal", value, currency: "EUR" });
  });

  it("shows a saved amount in the person's notation", () => {
    expect(render("de", "12500.5").input.value).toBe("12500,5");
  });
});
