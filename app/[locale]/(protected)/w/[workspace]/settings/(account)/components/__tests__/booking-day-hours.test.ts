import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  form: {
    workingHours: {
      monday: [{ start: "09:00", end: "17:00" }],
      tuesday: [
        { start: "09:00", end: "12:00" },
        { start: "13:00", end: "17:00" },
      ],
      sunday: [] as unknown[],
    },
  },
  errors: {} as Record<string, string[]>,
  isReadOnly: false,
  getError: (id: string): string[] | undefined => store.errors[id],
  setDay: vi.fn(),
  setHours: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ bookingLinkModalStore: store }) }));

import { BookingDayHours } from "../booking-day-hours";

const shown = (day: "monday" | "tuesday" | "sunday") =>
  renderToStaticMarkup(createElement(BookingDayHours, { day, label: day }));
const timeInputs = (html: string, label: string) =>
  html.match(/<input[^>]*>/gu)?.filter((input) => input.includes(`aria-label="${label}"`)) ?? [];
const timeInput = (html: string, label: string) => timeInputs(html, label)[0] ?? "";

beforeEach(() => {
  store.errors = {};
});

describe("the hours of one day", () => {
  it("marks the time that cannot be saved and says below the day what is wrong", () => {
    store.errors = { "workingHours.monday[0].end": ["The end must be after the start."] };

    const html = shown("monday");

    expect(html).toContain('id="workingHours.monday-error"');
    expect(html).toContain("The end must be after the start.");
    expect(timeInput(html, "Booking.fields.to")).toContain('aria-invalid="true"');
    expect(timeInput(html, "Booking.fields.to")).toContain('aria-describedby="workingHours.monday-error"');
    expect(timeInput(html, "Booking.fields.from")).toContain('aria-invalid="false"');
  });

  it("says once what both times have in common", () => {
    store.errors = { "workingHours.monday[0].start": ["Required"], "workingHours.monday[0].end": ["Required"] };

    const html = shown("monday");

    expect(html.match(/Required/gu)).toHaveLength(1);
    expect(timeInput(html, "Booking.fields.from")).toContain('aria-invalid="true"');
    expect(timeInput(html, "Booking.fields.to")).toContain('aria-invalid="true"');
  });

  it("says nothing about a day without an error, and shows a closed day as closed", () => {
    expect(shown("monday")).not.toContain("-error");
    expect(shown("sunday")).toContain("Booking.closed");
    expect(shown("sunday")).not.toContain('type="time"');
  });

  it("shows all hours of a day with a break, and marks only the time that is wrong", () => {
    store.errors = { "workingHours.tuesday[1].start": ["Required"] };

    const html = shown("tuesday");
    const [morningStart, afternoonStart] = timeInputs(html, "Booking.fields.from");

    expect(html.match(/value="[\d:]+"/gu)).toEqual([
      'value="09:00"',
      'value="12:00"',
      'value="13:00"',
      'value="17:00"',
    ]);
    expect(morningStart).toContain('aria-invalid="false"');
    expect(afternoonStart).toContain('aria-invalid="true"');
  });

  it("says below the day that its hours overlap", () => {
    store.errors = { "workingHours.tuesday": ["These hours overlap."] };

    expect(shown("tuesday")).toContain("These hours overlap.");
  });
});
