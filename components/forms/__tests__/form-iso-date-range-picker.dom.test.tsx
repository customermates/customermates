import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const form = vi.hoisted(() => ({ onChange: vi.fn(), value: undefined as unknown }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/forms/form-context", () => ({
  useAppForm: () => ({
    getError: () => undefined,
    getValue: () => form.value,
    isLoading: false,
    isReadOnly: false,
    onChange: form.onChange,
  }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ localeStore: { locale: "en" } }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    dateFormatMap: { descriptiveLong: String },
    dateTimeFormatMap: { descriptiveLong: String },
    resolvedFormattingLanguageTag: "en-US",
    use12Hour: false,
  }),
}));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => false }));

import { FormIsoDateRangePicker } from "../form-iso-date-range-picker";

let container: HTMLDivElement;
let root: Root;

function clickDay(day: number) {
  const button = container.querySelector<HTMLElement>(`button[data-day="2026-03-${String(day).padStart(2, "0")}"]`);
  if (!button) throw new Error(`Expected March ${day} in the calendar`);
  act(() => button.click());
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  form.onChange.mockClear();
  form.value = "2026-03-05,2026-03-10";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
});

describe("a range of days in a form", () => {
  it.each(["America/Los_Angeles", "America/New_York", "UTC", "Europe/Berlin", "Pacific/Auckland"])(
    "keeps its first day when it gets a later end in %s",
    (timeZone) => {
      vi.stubEnv("TZ", timeZone);
      act(() => root.render(<FormIsoDateRangePicker inline id="window" />));

      clickDay(12);

      expect(form.onChange).toHaveBeenCalledExactlyOnceWith("window", "2026-03-05,2026-03-12");
    },
  );

  it.each([
    { day: 5, name: "first" },
    { day: 10, name: "last" },
  ])("stays open when only its $name day is left", ({ day }) => {
    vi.stubEnv("TZ", "Europe/Berlin");
    const onPicked = vi.fn();
    act(() => root.render(<FormIsoDateRangePicker inline id="window" onPicked={onPicked} />));

    clickDay(day);

    expect(form.onChange).toHaveBeenCalledOnce();
    expect(onPicked).not.toHaveBeenCalled();
  });
});
