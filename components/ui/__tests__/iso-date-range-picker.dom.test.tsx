import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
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

import { IsoDateRangePicker } from "../iso-date-range-picker";

const march = (day: number, hours = 0, minutes = 0) => new Date(2026, 2, day, hours, minutes);
const onChange = vi.fn();
const onPicked = vi.fn();

let container: HTMLDivElement;
let root: Root;

function render(props: Partial<ComponentProps<typeof IsoDateRangePicker>>) {
  act(() => root.render(<IsoDateRangePicker inline id="window" onChange={onChange} onPicked={onPicked} {...props} />));
}

function required<T>(element: T | null | undefined): T {
  if (!element) throw new Error("Expected element to exist");
  return element;
}

const clickDay = (key: string) =>
  act(() => required(container.querySelector<HTMLButtonElement>(`button[data-day="${key}"]`)).click());

const timeFields = () => [...container.querySelectorAll<HTMLInputElement>("input")];

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ now: march(9, 12), toFake: ["Date"] });
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("a range picker", () => {
  it("gives the first and the last day, and says that it was picked once they differ", () => {
    render({});
    clickDay("2026-03-05");
    expect(onChange).toHaveBeenLastCalledWith(["2026-03-05", "2026-03-05"]);
    expect(onPicked).not.toHaveBeenCalled();

    render({ from: march(5), to: march(5) });
    clickDay("2026-03-10");
    expect(onChange).toHaveBeenLastCalledWith(["2026-03-05", "2026-03-10"]);
    expect(onPicked).toHaveBeenCalledOnce();
  });

  it("gives nothing once its only day is clicked again", () => {
    render({ from: march(5), to: march(5) });

    clickDay("2026-03-05");

    expect(onChange).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("keeps the one time it knows while its last day is missing", () => {
    render({ dateOnly: false, from: march(5, 9, 15) });

    clickDay("2026-03-10");

    expect(onChange).toHaveBeenCalledExactlyOnceWith([march(5, 9, 15).toISOString(), march(10).toISOString()]);
  });

  it("shows the two times at once, or only with a range where that is asked for", () => {
    render({ dateOnly: false });
    expect(timeFields().map(({ disabled }) => disabled)).toEqual([true, true]);

    render({ dateOnly: false, timesNeedRange: true });
    expect(timeFields()).toEqual([]);

    render({ dateOnly: false, from: march(5, 9, 15), timesNeedRange: true, to: march(10, 17, 30) });
    expect(timeFields().map(({ disabled, value }) => ({ disabled, value }))).toEqual([
      { disabled: false, value: "09:15" },
      { disabled: false, value: "17:30" },
    ]);
  });

  it("shows both days on its button only when it has both", () => {
    render({ from: march(5), inline: false, placeholder: "Any time" });
    expect(container.textContent).toBe("Any time");

    render({ from: march(5), inline: false, placeholder: "Any time", to: march(10) });
    expect(container.textContent).toBe("Thu Mar 05 2026 – Tue Mar 10 2026");
  });
});
