import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CalculatedValue, RecordFieldView } from "@/features/records/record-model.schema";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formattingLocale: "en-US", formatNumber: (value: number) => String(value) }),
}));

import { RecordValue } from "@/components/records/record-value";

const money = { id: "value", label: "Value", valueType: "currency", options: [] } as unknown as RecordFieldView;
const number = { id: "quantity", label: "Quantity", valueType: "number", options: [] } as unknown as RecordFieldView;
const decimal = (amount: string, currency: string | null): CalculatedValue =>
  ({ state: "value", value: { kind: "decimal", value: amount, currency } }) as CalculatedValue;
const rendered = (field: RecordFieldView, result: CalculatedValue, compact?: boolean) =>
  renderToStaticMarkup(createElement(RecordValue, { field, result, compact }));
const amount = (text: string) => `<span class="font-mono tabular-nums">${text}</span>`;

describe("money on cards", () => {
  it("is the same amount in a chip as in the row", () => {
    for (const compact of [true, false]) {
      expect(rendered(money, decimal("342000", "EUR"), compact)).toBe(amount("€342,000.00"));
      expect(rendered(money, decimal("1249500.5", "EUR"), compact)).toBe(amount("€1,249,500.50"));
    }
  });

  it("never shows more decimals than the field allows", () => {
    const whole = { ...money, format: { decimalPlaces: 0 } } as unknown as RecordFieldView;
    expect(rendered(whole, decimal("19.8765", "EUR"), true)).toBe(amount("€20"));
    expect(rendered(whole, decimal("1250000", "EUR"), true)).toBe(amount("€1,250,000"));
    expect(rendered(money, decimal("19.8765", "EUR"), true)).toBe(amount("€19.88"));
  });

  it("keeps plain numbers in full even when compact", () => {
    expect(rendered(number, decimal("1050", null), true)).toBe(amount("1,050"));
  });
});
