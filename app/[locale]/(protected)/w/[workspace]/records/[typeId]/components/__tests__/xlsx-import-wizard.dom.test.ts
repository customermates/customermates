import type { Root } from "react-dom/client";
import type { AppLocale } from "@/i18n/locale-registry";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IntlStore } from "@/core/stores/intl.store";
import { fields, labels, model, PROJECT } from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";
import { reasonsOfInvalidControls } from "@/tests/helpers/invalid-controls";

const harness = vi.hoisted(() => ({ intlStore: null as unknown }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { value?: string }) => (values?.value ? `${key}:${values.value}` : key),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ intlStore: harness.intlStore }) }));

import { XlsxImportWizard } from "../xlsx-import-wizard";
import { XlsxImportWizardStore } from "../xlsx-import-wizard.store";

let container: HTMLDivElement;
let root: Root;

async function mapping(locale: AppLocale, rows: string[]) {
  const intlStore = new IntlStore({ userStore: { user: null }, localeStore: { locale } } as never);
  intlStore.markClientHydrated();
  harness.intlStore = intlStore;
  const store = new XlsxImportWizardStore(model, PROJECT, labels, {} as never, locale);
  const csv = ["Name;Budget;Start date;Active;Notes", ...rows].join("\n");
  await store.load("projects.csv", Promise.resolve(new TextEncoder().encode(csv).buffer as ArrayBuffer));
  await store.advance(String);
  expect(store.mapping).toEqual(
    [fields.name, fields.budget, fields.start, fields.active, fields.notes].map(({ id }) => `field:${id}`),
  );
  return store;
}

async function preview(locale: AppLocale, rows: string[]) {
  const store = await mapping(locale, rows);
  await store.advance(String);
  act(() => root.render(createElement(XlsxImportWizard, { store })));
  return [...container.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].slice(1).map((cell) => cell.textContent?.replace(/\s/gu, " ")),
  );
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

describe("the columns of a spreadsheet import", () => {
  it("says at both columns that go to the same field what is wrong", async () => {
    const store = await mapping("en", ["Atlas;12.500;03/04/2026;yes;Hello"]);
    act(() => root.render(createElement(XlsxImportWizard, { store })));
    expect(reasonsOfInvalidControls(container)).toEqual([]);

    act(() => store.setTarget(4, `field:${fields.name.id}`));

    const duplicate = "DataTransfer.xlsxImport.duplicate";
    expect([...container.querySelectorAll('[aria-invalid="true"]')].map(({ id }) => id)).toEqual([
      "xlsx-import-target-0",
      "xlsx-import-target-4",
    ]);
    expect(reasonsOfInvalidControls(container)).toEqual([duplicate, duplicate]);
  });
});

describe("spreadsheet import preview", () => {
  it("shows amounts and dates as they will be stored, in the person's language", async () => {
    const rows = ["Atlas;12.500;03/04/2026;ja;Hello", "Borealis;0,5;;;"];
    expect(await preview("de", ["Atlas;12.500;03/04/2026;ja;Hello"])).toEqual([
      ["Atlas", "12.500,00 €", "3. Apr. 2026", "RecordModel.yes", "Hello"],
    ]);
    expect(await preview("en", ["Atlas;12.500;03/04/2026;yes;Hello"])).toEqual([
      ["Atlas", "€12,500.00", "Mar 4, 2026", "RecordModel.yes", "Hello"],
    ]);
    expect(await preview("en", rows)).toEqual([
      ["Atlas", "€12,500.00", "Mar 4, 2026", "RecordModel.yes", "Hello"],
      ["Borealis", "€0.50", "", "", ""],
    ]);
  });

  it("keeps the original text next to the problem of a cell that cannot be read", async () => {
    const [first] = await preview("de", ["Atlas;1.234,50;;;", "Borealis;1,234.50;;;"]);
    expect(first[1]).toBe("1.234,50DataTransfer.xlsxImport.issues.invalidNumber:1.234,50");
  });
});
