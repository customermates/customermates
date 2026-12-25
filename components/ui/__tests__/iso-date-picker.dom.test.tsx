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

import { IsoDatePicker } from "../iso-date-picker";

const march = (day: number, hours = 0, minutes = 0) => new Date(2026, 2, day, hours, minutes);
const onChange = vi.fn();
const onPicked = vi.fn();

let container: HTMLDivElement;
let root: Root;

function render(props: Partial<ComponentProps<typeof IsoDatePicker>>) {
  act(() =>
    root.render(<IsoDatePicker inline id="due" timeLabel="Time" onChange={onChange} onPicked={onPicked} {...props} />),
  );
}

function required<T>(element: T | null | undefined): T {
  if (!element) throw new Error("Expected element to exist");
  return element;
}

const day = (key: string) => required(document.querySelector<HTMLButtonElement>(`button[data-day="${key}"]`));
const preset = (key: string) =>
  required(
    [...document.querySelectorAll("button")].find(({ textContent }) => textContent === `Common.datePresets.${key}`),
  );
const click = (element: HTMLElement) => act(() => element.click());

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

describe("a date picker", () => {
  it("gives a plain day, and nothing once the same day is clicked again", () => {
    render({ selected: march(5) });

    click(day("2026-03-12"));
    click(day("2026-03-05"));

    expect(onChange.mock.calls).toEqual([["2026-03-12"], [undefined]]);
    expect(onPicked).toHaveBeenCalledOnce();
  });

  it("keeps the time when it gets another day", () => {
    render({ dateOnly: false, selected: march(5, 9, 15) });

    click(day("2026-03-12"));
    click(preset("inAWeek"));

    expect(onChange.mock.calls).toEqual([[march(12, 9, 15).toISOString()], [march(16, 9, 15).toISOString()]]);
    expect(onPicked).not.toHaveBeenCalled();
  });

  it("keeps the day when it gets another time", () => {
    render({ dateOnly: false, selected: march(5, 9, 15) });
    const time = required(container.querySelector<HTMLInputElement>("#due-time"));

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(time, "17:30");
      time.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      time.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(march(5, 17, 30).toISOString());
  });

  it.each([
    { key: "ArrowUp", minutes: 9 * 60 + 15, text: "09:15" },
    { key: "ArrowDown", minutes: 8 * 60 + 45, text: "08:45" },
  ])("steps from the suggested time with $key while the time is empty", ({ key, minutes, text }) => {
    render({ dateOnly: false });
    const time = required(container.querySelector<HTMLInputElement>("#due-time"));

    act(() => {
      time.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
    });

    expect(time.value).toBe(text);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(march(9, 0, minutes).toISOString());
  });

  it("offers no day and no preset before the first allowed day", () => {
    render({ min: march(16) });

    expect(
      [day("2026-03-15"), day("2026-03-16"), preset("today"), preset("inAWeek")].map((button) => button.disabled),
    ).toEqual([true, false, true, false]);
  });

  it("changes nothing while it is read only", () => {
    render({ readOnly: true, selected: march(5) });

    click(day("2026-03-12"));
    click(preset("today"));

    expect(onChange).not.toHaveBeenCalled();
    expect(onPicked).not.toHaveBeenCalled();
  });

  it("opens with the month it showed last", () => {
    render({ inline: false, selected: march(5) });
    const button = required(container.querySelector<HTMLButtonElement>("#due"));

    click(button);
    click(required(document.querySelector<HTMLButtonElement>(".rdp-button_next")));
    click(button);
    expect(document.querySelector("[role='grid']")).toBeNull();
    click(button);

    expect(day("2026-04-15").disabled).toBe(false);
  });
});
