import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  form: { workingHours: { monday: [{ start: "09:00", end: "17:00" }], sunday: [] as unknown[] } },
  errors: {} as Record<string, string[]>,
  isReadOnly: false,
  getError: (id: string): string[] | undefined => store.errors[id],
  setDay: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ bookingLinkModalStore: store }) }));
vi.mock("@/components/forms/form-context", () => ({ useAppForm: () => store }));

import { BookingDayHours } from "../booking-day-hours";

const shown = (day: "monday" | "sunday") => renderToStaticMarkup(createElement(BookingDayHours, { day, label: day }));
const timeInput = (html: string, label: string) =>
  html.match(/<input[^>]*>/gu)?.find((input) => input.includes(`aria-label="${label}"`)) ?? "";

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
});
