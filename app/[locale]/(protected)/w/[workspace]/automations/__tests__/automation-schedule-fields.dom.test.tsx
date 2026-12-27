import type { Root } from "react-dom/client";
import type { DraftTrigger } from "../components/automation-draft";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { time?: string; schedule?: string }) =>
    [key, values?.time, values?.schedule].filter(Boolean).join(" "),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatTime: (date: Date) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date),
  }),
}));

import { AutomationScheduleFields } from "../components/automation-schedule-fields";

const onChange = vi.fn();

let container: HTMLDivElement;
let root: Root;

function render(trigger: Partial<DraftTrigger>) {
  act(() =>
    root.render(
      <AutomationScheduleFields
        trigger={{ kind: "schedule", cronExpression: "5 14 * * *", timezone: "UTC", ...trigger } as DraftTrigger}
        onChange={onChange}
      />,
    ),
  );
}

const zoneButton = () => {
  const label = [...container.querySelectorAll("label")].find(
    (item) => item.textContent === "AutomationRules.builder.timezone",
  );
  const button = label && document.getElementById(label.htmlFor);
  if (!button) throw new Error("Expected the time zone field to carry its label");
  return button;
};

const offered = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]')].map((item) => item.textContent);

function search(text: string) {
  const input = document.querySelector<HTMLInputElement>('[data-slot="command-input"]');
  if (!input) throw new Error("Expected a search field");
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", text, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("the schedule of an automation", () => {
  it("writes its time in the notation of the reader", () => {
    render({});

    expect(container.textContent).toContain("2:05 PM");
    expect(container.textContent).not.toContain("14:05");
  });

  it("finds a time zone by the name of its city, written with a blank", () => {
    render({});
    act(() => zoneButton().click());

    search("new york");
    expect(offered()).toEqual(["America/New York"]);

    act(() => document.querySelector<HTMLElement>('[data-slot="command-item"]')?.click());
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ timezone: "America/New_York" });
  });

  it("shows a time zone that was saved under an older name with the name it has today", () => {
    render({ timezone: "Europe/Kiev" });

    expect(zoneButton().textContent).toBe("Europe/Kyiv");
  });
});
