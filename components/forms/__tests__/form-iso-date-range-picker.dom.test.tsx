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

const march = (day: number, hours: number, minutes = 0) => new Date(2026, 2, day, hours, minutes).toISOString();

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
  vi.useRealTimers();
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

describe("a range with times in a form", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 2, 9, 12), toFake: ["Date"] });
    form.value = `${march(5, 9)},${march(10, 17, 30)}`;
    act(() => root.render(<FormIsoDateRangePicker inline dateOnly={false} id="window" />));
  });

  it.each([
    { day: 12, range: [march(5, 9), march(12, 17, 30)], text: "a later end" },
    { day: 3, range: [march(3, 9), march(10, 17, 30)], text: "an earlier start" },
    { day: 10, range: [march(10, 9), march(10, 17, 30)], text: "only its last day" },
    { day: 5, range: [march(5, 9), march(5, 17, 30)], text: "only its first day" },
  ])("keeps the time of its start and of its end when it gets $text", ({ day, range }) => {
    clickDay(day);

    expect(form.onChange).toHaveBeenCalledExactlyOnceWith("window", range.join(","));
  });

  it.each([
    { preset: "today", range: [march(9, 9), march(9, 17, 30)] },
    { preset: "inAWeek", range: [march(16, 9), march(16, 17, 30)] },
    { preset: "next7Days", range: [march(9, 9), march(15, 17, 30)] },
  ])("keeps both times with the preset $preset", ({ preset, range }) => {
    const button = [...container.querySelectorAll("button")].find(
      ({ textContent }) => textContent === `Common.datePresets.${preset}`,
    );
    act(() => button?.click());

    expect(form.onChange).toHaveBeenCalledExactlyOnceWith("window", range.join(","));
  });
});
