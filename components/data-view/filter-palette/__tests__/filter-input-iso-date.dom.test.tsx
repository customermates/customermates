import type { ReactElement } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const draft = vi.hoisted(() => ({ onChange: vi.fn(), value: undefined as unknown }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/forms/form-context", () => ({
  useAppForm: () => ({
    flushPendingChanges: () => undefined,
    getValue: () => draft.value,
    isDisabled: false,
    onChange: draft.onChange,
  }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ localeStore: { locale: "en" } }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    dateFormatMap: { descriptiveLong: (date: Date) => date.toDateString() },
    dateTimeFormatMap: { descriptiveLong: (date: Date) => date.toISOString() },
    resolvedFormattingLanguageTag: "en-US",
    use12Hour: false,
  }),
}));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => false }));

import { FilterInputIsoDate } from "../inputs/filter-input-iso-date";
import { FilterInputIsoDateRange } from "../inputs/filter-input-iso-date-range";

let container: HTMLDivElement;
let root: Root;

function render(value: unknown, input: ReactElement): HTMLButtonElement {
  draft.value = value;
  act(() => root.render(input));
  const button = container.querySelector<HTMLButtonElement>("#value");
  if (!button) throw new Error("Expected the button of the date input");
  return button;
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
  vi.unstubAllEnvs();
});

describe.each(["America/Los_Angeles", "America/New_York", "UTC", "Europe/Berlin", "Pacific/Auckland"])(
  "the date inputs of a filter in %s",
  (timeZone) => {
    beforeEach(() => vi.stubEnv("TZ", timeZone));

    it("shows the day the filter holds", () => {
      const button = render("2026-03-05", <FilterInputIsoDate isValidFilter id="value" />);

      expect(button.textContent).toBe("Thu Mar 05 2026");
    });

    it("shows both days of a range and keeps the first when the last one changes", () => {
      const button = render(["2026-03-05", "2026-03-10"], <FilterInputIsoDateRange isValidFilter id="value" />);

      expect(button.textContent).toBe("Thu Mar 05 2026 – Tue Mar 10 2026");

      act(() => button.click());
      act(() => document.querySelector<HTMLButtonElement>('button[data-day="2026-03-12"]')?.click());

      expect(draft.onChange).toHaveBeenCalledExactlyOnceWith("value", ["2026-03-05", "2026-03-12"]);
    });

    it("keeps reading a moment as that moment", () => {
      const moment = new Date(2026, 2, 5, 9, 15).toISOString();
      const button = render(moment, <FilterInputIsoDate isValidFilter granularity="minute" id="value" />);

      expect(button.textContent).toBe(moment);
    });
  },
);
