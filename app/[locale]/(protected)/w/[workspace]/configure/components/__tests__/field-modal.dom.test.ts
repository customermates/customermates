import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RootStore } from "@/core/stores/root.store";
import { RootStoreContext } from "@/core/stores/root-store.provider";
import { parseLocalizedNumberToCanonical } from "@/core/utils/localized-number";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../../../records/actions", () => ({
  applyRecordConfigurationAction: vi.fn(),
  previewRecordConfigurationAction: vi.fn(),
}));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: vi.fn() }));
vi.mock("@/app/components/agent-chat/record-ai-action", () => ({ useRecordAiAction: () => null }));
vi.mock("@/components/records/record-configuration-preview", () => ({ RecordConfigurationPreview: () => null }));
vi.mock("@/components/records/record-operation-progress", () => ({ RecordOperationProgress: () => null }));
vi.mock("@/components/forms/form-autocomplete-currency", () => ({ FormAutocompleteCurrency: () => null }));
vi.mock("@/components/forms/form-switch", () => ({ FormSwitch: () => null }));
vi.mock("@/components/forms/form-select", () => ({
  FormSelect: ({ id }: { id: string }) => createElement("select", { id }),
}));
vi.mock("../use-configuration-deletion", () => ({ useConfigurationDeletion: () => ({ isBusy: false }) }));
vi.mock("../model-change-sheet", () => ({ ModelChangeSheet: ({ children }: { children: ReactNode }) => children }));
vi.mock("../model-change-recovery", () => ({ ModelChangeRecovery: () => null }));
vi.mock("../calculation-flow-editor", () => ({ CalculationFlow: () => null }));
vi.mock("../used-by-section", () => ({ UsedBySection: () => null }));
vi.mock("../../../records/[typeId]/components/record-input-field", () => ({
  RecordInputField: ({ id }: { id: string }) => createElement("input", { id }),
}));

import { FieldModal } from "../field-modal";
import { FieldModalStore } from "../field-modal.store";

const company = "6487f9fb-7b10-439a-b783-9d3da8184b14";
const id = (key: string) => presetId(company, key);
const rootStore = {
  registerModalStore: vi.fn(),
  localeStore: { locale: "en", getTranslation: (key: string) => key },
  intlStore: {
    formattingLocale: "en-US",
    formatDecimalForEditing: (value: string) => value,
    parseNumberToCanonical: (value: string) => value,
  },
} as unknown as RootStore;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function show(store: FieldModalStore, stores = rootStore) {
  const modal = createElement(FieldModal, { store, onDeleted: vi.fn() });
  act(() => root.render(createElement(RootStoreContext.Provider, { value: stores }, modal)));
}

function sectionTitle(title: string) {
  return [...host.querySelectorAll<HTMLElement>("[data-slot='collapsible-section-trigger']")].find((trigger) =>
    trigger.textContent?.includes(title),
  );
}

function section(title: string) {
  return sectionTitle(title)?.closest("[data-slot='collapsible-section']");
}

const moreOptions = () => section("RecordModel.calculationFlow.moreOptions");

describe("a field with choices", () => {
  it.each([
    { mistake: "a choice without a name", label: "", rank: "3", field: "label", correct: "Open" },
    { mistake: "a wrong number", label: "Open", rank: "third", field: "cells", correct: "3" },
  ])("opens its folded choices when $mistake is in them, and keeps them open", async (choice) => {
    const store = new FieldModalStore(rootStore, createCrmPreset(company), vi.fn());
    store.edit(store.model, id("service"), null, { valueType: "select", label: "Kind" });
    store.addAttributeColumn("rank", "number");
    store.addOption();
    const cell = `choices.options.0.cells.${store.form.choices.columns[0].id}`;
    store.onChange("choices.options.0.label", choice.label);
    store.onChange(cell, choice.rank);
    show(store);
    act(() => sectionTitle("RecordModel.options")?.click());
    expect(section("RecordModel.options")?.getAttribute("data-state")).toBe("closed");

    await act(() => store.onSubmit());

    const field = choice.field === "label" ? "choices.options.0.label" : cell;
    expect(store.getError(field)).toHaveLength(1);
    expect(section("RecordModel.options")?.getAttribute("data-state")).toBe("open");
    expect(host.querySelector(`[id="${field}"]`)?.getAttribute("aria-invalid")).toBe("true");

    act(() => store.onChange(field, choice.correct));

    expect(store.error).toBeUndefined();
    expect(section("RecordModel.options")?.getAttribute("data-state")).toBe("open");
  });

  it("reads the number of a choice in the notation of the person", () => {
    const german = {
      ...rootStore,
      intlStore: {
        ...rootStore.intlStore,
        parseNumberToCanonical: (value: string) => parseLocalizedNumberToCanonical(value, "de-DE"),
      },
    } as unknown as RootStore;
    const store = new FieldModalStore(german, createCrmPreset(company), vi.fn());
    store.edit(store.model, id("service"), null, { valueType: "select", label: "Kind" });
    store.addAttributeColumn("price", "number");
    store.addOption();
    const column = store.form.choices.columns[0].id;
    show(store, german);

    const input = host.querySelector<HTMLInputElement>(`[id="choices.options.0.cells.${column}"]`);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "1.500");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(store.form.choices.options[0].cells[column]).toBe("1500");
  });
});

describe("a calculated field", () => {
  it.each([
    { field: "triggerFieldId", trigger: "", value: id("service.amount") },
    { field: "triggerValue", trigger: id("service.amount"), value: "12" },
  ])("opens its further options when $field in them is missing, and keeps them open", async (missing) => {
    const { field, trigger, value } = missing;
    const store = new FieldModalStore(rootStore, createCrmPreset(company), vi.fn());
    store.edit(store.model, id("service"), null);
    store.onChange("label", "Amount when changed");
    store.chooseSource("formula");
    store.onChange("expression", { kind: "field", fieldId: id("service.amount") });
    store.onChange("updates", "whenChanged");
    store.onChange("triggerFieldId", trigger);
    show(store);
    expect(moreOptions()?.getAttribute("data-state")).toBe("closed");

    await act(() => store.onSubmit());

    expect(store.getError(field)).toHaveLength(1);
    expect(moreOptions()?.getAttribute("data-state")).toBe("open");
    expect(moreOptions()?.querySelector(`#${field}`)).not.toBeNull();

    act(() => store.onChange(field, value));

    expect(store.getError(field)).toBeUndefined();
    expect(moreOptions()?.getAttribute("data-state")).toBe("open");
  });

  it("asks for a linked record when the value is to be saved with one and the calculation reads none", async () => {
    const store = new FieldModalStore(rootStore, createCrmPreset(company), vi.fn());
    store.edit(store.model, id("lineItem"), null);
    store.onChange("label", "Agreed price");
    store.chooseSource("formula");
    store.onChange("expression", { kind: "field", fieldId: id("lineItem.quantity") });
    store.onChange("updates", "whenLinked");
    show(store);

    await act(() => store.onSubmit());

    expect(store.getError("updates")).toEqual(["RecordModel.calculationFlow.missing.linked"]);
    expect(moreOptions()?.getAttribute("data-state")).toBe("open");

    act(() =>
      store.onChange("expression", {
        kind: "related",
        relationId: id("lineItem.service"),
        direction: "outgoing",
        reducer: "one",
        expression: { kind: "field", fieldId: id("service.amount") },
      }),
    );
    expect(store.usesOwnLink).toBe(true);
    act(() => store.onChange("updates", "create"));
    expect(store.getError("updates")).toBeUndefined();
  });
});
