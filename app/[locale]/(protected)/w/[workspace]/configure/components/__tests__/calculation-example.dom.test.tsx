import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RootStore } from "@/core/stores/root.store";
import type { CalculationPreview } from "@/features/records/preview-calculation.interactor";
import type { RecordField } from "@/features/records/record-model.schema";

import { TooltipProvider } from "@/components/ui/tooltip";
import { RootStoreContext } from "@/core/stores/root-store.provider";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { recordInvariant } from "@/features/records/record-invariant";

const previewCalculationAction = vi.hoisted(() => vi.fn());
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/app/components/agent-chat/actions", () => ({ draftCalculationAction: vi.fn() }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => ({
  applyRecordConfigurationAction: vi.fn(),
  previewCalculationAction,
  previewRecordConfigurationAction: vi.fn(),
}));
vi.mock("../calculation-literal-input", () => ({ CalculationLiteralInput: () => null }));
vi.mock("../calculation-picker", () => ({ CalculationPicker: () => null }));
vi.mock("@/components/records/record-value", () => ({
  RecordValue: ({ result }: { result: { value: { value: string } } }) => result.value.value,
  useRecordValueFormat: () => ({ decimal: String, isoDate: String }),
}));

import { CalculationFlow } from "../calculation-flow-editor";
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
const examples = [
  { recordId: "first", title: "Harbor deal" },
  { recordId: "second", title: "Airport deal" },
];

let host: HTMLElement;
let root: Root;
let answer: (result: { ok: true; data: CalculationPreview } | { ok: false }) => Promise<unknown>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  previewCalculationAction.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = (result) => {
          resolve(result);
          return act(() => vi.advanceTimersByTimeAsync(0));
        };
      }),
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const row = () => host.querySelector("[data-calculation-example]");
const asked = () => act(() => vi.advanceTimersByTimeAsync(300));
const worth = (recordId: string, value: string) =>
  answer({
    ok: true,
    data: { examples, recordId, value: { state: "value", value: { kind: "decimal", value, currency: "EUR" } } },
  });

function open() {
  const store = new FieldModalStore(rootStore, createCrmPreset(company), vi.fn());
  const weighted = store.model.fields.find((field) => field.id === id("deal.weightedValue"));
  store.edit(store.model, id("deal"), recordInvariant(weighted) as RecordField);
  act(() =>
    root.render(
      <RootStoreContext.Provider value={rootStore}>
        <TooltipProvider>
          <CalculationFlow store={store} />
        </TooltipProvider>
      </RootStoreContext.Provider>,
    ),
  );
  return store;
}

describe("the example below a calculation", () => {
  it("has its row from the start, so that nothing moves when the first answer comes", async () => {
    open();

    expect(row()?.getAttribute("aria-busy")).toBe("true");

    await asked();
    await worth("first", "82.5");

    expect(row()?.textContent).toContain("Harbor deal");
    expect(row()?.textContent).toContain("82.5");
    expect(row()?.hasAttribute("aria-busy")).toBe(false);
  });

  it("keeps its row while a changed calculation is worked out, without the old value", async () => {
    const store = open();
    await asked();
    await worth("first", "82.5");

    act(() => store.onChange("expression", { kind: "field", fieldId: id("deal.totalValue") }));

    expect(row()?.textContent).toContain("Harbor deal");
    expect(row()?.textContent).not.toContain("82.5");

    await asked();
    await worth("first", "165");

    expect(row()?.textContent).toContain("165");
  });

  it("takes back why there is no example while a changed calculation is worked out", async () => {
    const store = open();
    await asked();
    await answer({ ok: true, data: { examples: [], recordId: null, value: { state: "restricted" } } });
    expect(row()?.textContent).toBe("RecordModel.calculationFlow.example.restricted");

    act(() => store.onChange("expression", { kind: "field", fieldId: id("deal.totalValue") }));

    expect(row()?.textContent).toBe("");
  });

  it("shows the next example under the same button, which keeps the focus", async () => {
    open();
    await asked();
    await worth("first", "82.5");
    const button = row()?.querySelector("button");
    act(() => button?.focus());

    act(() => button?.click());

    expect(row()?.textContent).toContain("Airport deal");
    expect(document.activeElement).toBe(button);

    await asked();
    await worth("second", "12");

    expect(row()?.textContent).toContain("12");
    expect(document.activeElement).toBe(button);
  });

  it("goes when no example can be had", async () => {
    open();
    await asked();
    expect(row()).not.toBeNull();

    await answer({ ok: false });

    expect(row()).toBeNull();
  });
});
