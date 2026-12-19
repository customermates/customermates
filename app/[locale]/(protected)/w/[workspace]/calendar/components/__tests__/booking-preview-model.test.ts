import type { BookingLinkForm } from "../../../settings/(account)/components/booking-link-modal.store";
import type { BookingSetup } from "@/ee/calendar/booking-setup";

import { describe, expect, it } from "vitest";

import { DEFAULT_WORKING_HOURS } from "@/ee/calendar/working-hours";

import { type BookingPreviewContext, bookingPreviewPage, bookingPreviewSlots } from "../booking/booking-preview-model";
import { bookingForm } from "./booking-fixtures";

const RECORD_LIST = "30000000-0000-4000-8000-000000000001";
const NOTE = "30000000-0000-4000-8000-000000000002";
const CALENDAR = "10000000-0000-4000-8000-000000000001";

const SETUP: BookingSetup = {
  calendars: [{ id: CALENDAR, name: "Work", provider: "google", timeZone: null, accountLabel: null }],
  relationships: [],
  blockedReason: null,
  lists: [
    {
      id: RECORD_LIST,
      label: "Actions",
      hasChannels: false,
      primaryFieldId: null,
      dateFields: [],
      questionFields: [
        {
          id: NOTE,
          label: "Note",
          question: {
            fieldId: NOTE,
            label: "Note",
            helpText: null,
            required: false,
            valueType: "text",
            multiple: false,
            options: [],
            currency: null,
          },
        },
      ],
    },
  ],
};

const CONTEXT: BookingPreviewContext = {
  hostName: "Test User",
  hostAvatarUrl: "https://images.example.com/test-user.png",
  workspaceName: "Acme",
  fallbackTitle: "Your booking page",
  now: new Date("2026-11-16T06:00:00.000Z"),
};

function form(overrides: Partial<BookingLinkForm> = {}): BookingLinkForm {
  return bookingForm({ calendarId: CALENDAR, ...overrides });
}

describe("booking preview page", () => {
  it("shows what the visitor reads: title, text, length, video provider and host with workspace", () => {
    const page = bookingPreviewPage(
      form({ description: "  Pick a time  ", durationMinutes: 45, withVideo: true }),
      SETUP,
      CONTEXT,
    );

    expect(page).toMatchObject({
      title: "Intro call",
      description: "Pick a time",
      durationMinutes: 45,
      showDuration: true,
      video: "google",
      identity: { primary: "Test User", secondary: "Acme", image: { kind: "initials", name: "Test User" } },
      questions: [],
    });
  });

  it("follows the appearance settings of the draft", () => {
    const page = (overrides: Partial<BookingLinkForm>) => bookingPreviewPage(form(overrides), SETUP, CONTEXT);

    expect(page({ nameShown: "custom", customName: " Customermates " }).identity).toMatchObject({
      primary: "Customermates",
      secondary: null,
    });
    expect(page({ nameShown: "none", imageShown: "none" }).identity).toEqual({
      primary: null,
      secondary: null,
      image: null,
    });
    expect(page({ imageShown: "hostPhoto" }).identity.image).toEqual({
      kind: "image",
      url: "https://images.example.com/test-user.png",
      shape: "photo",
      alt: "Test User",
    });
    expect(
      page({ imageShown: "uploaded", imagePreviewUrl: "data:image/png;base64,AAAA" }).identity.image,
    ).toMatchObject({ kind: "image", url: "data:image/png;base64,AAAA" });
    expect(page({ withVideo: true, showVideo: false }).video).toBeNull();
    expect(page({ showDuration: false }).showDuration).toBe(false);
    expect(page({ accentColor: "#1d4ed8" }).brand).toEqual({ accentColor: "#1d4ed8", logoUrl: null });
  });

  it("names the workspace instead of a host for a round robin draft that names further hosts", () => {
    const identity = (overrides: Partial<BookingLinkForm>) =>
      bookingPreviewPage(form(overrides), SETUP, CONTEXT).identity.primary;

    expect(identity({})).toBe("Test User");
    expect(identity({ assignment: "roundRobin" })).toBe("Test User");
    expect(identity({ assignment: "roundRobin", hostUserIds: ["40000000-0000-4000-8000-000000000001"] })).toBe("Acme");
  });

  it("falls back to the placeholder title while the title is empty", () => {
    expect(bookingPreviewPage(form({ title: "  " }), SETUP, CONTEXT).title).toBe("Your booking page");
  });

  it("asks the questions of the chosen list with the label and required flag of the page", () => {
    const page = bookingPreviewPage(
      form({ recordTypeId: RECORD_LIST, questions: [{ fieldId: NOTE, label: "What is it about?", required: true }] }),
      SETUP,
      CONTEXT,
    );

    expect(page.questions).toEqual([
      expect.objectContaining({ fieldId: NOTE, label: "What is it about?", required: true, valueType: "text" }),
    ]);
  });

  it("drops questions of a list that is not chosen or of a field that is gone", () => {
    const gone = form({ recordTypeId: RECORD_LIST, questions: [{ fieldId: "missing", required: false }] });
    const unchosen = form({ recordTypeId: "", questions: [{ fieldId: NOTE, required: false }] });

    expect(bookingPreviewPage(gone, SETUP, CONTEXT).questions).toEqual([]);
    expect(bookingPreviewPage(unchosen, SETUP, CONTEXT).questions).toEqual([]);
  });

  it("lets the calendar page as far as Bookable until, or the horizon counted from Bookable from", () => {
    expect(bookingPreviewPage(form({ bookableUntil: "2026-11-20" }), SETUP, CONTEXT).horizonEndsAt).toBe(
      "2026-11-20T23:59:59.999Z",
    );
    expect(bookingPreviewPage(form({ bookableFrom: "2027-01-13" }), SETUP, CONTEXT).horizonEndsAt).toBe(
      "2027-02-12T00:00:00.000Z",
    );
  });
});

describe("booking preview slots", () => {
  const monday = new Date("2026-11-16T06:00:00.000Z");

  it("offers the working hours of the next days in the page's time zone", () => {
    const slots = bookingPreviewSlots(form(), monday);

    expect(slots[0]).toEqual({ startsAt: "2026-11-16T09:00:00.000Z", endsAt: "2026-11-16T09:30:00.000Z" });
    expect(slots.every((slot) => new Date(slot.startsAt) < new Date("2026-11-30T06:00:00.000Z"))).toBe(true);
  });

  it("follows the length, the buffer and the closed days of the draft", () => {
    const workingHours = structuredClone(DEFAULT_WORKING_HOURS);
    workingHours.monday = [];
    const slots = bookingPreviewSlots(form({ durationMinutes: 60, workingHours }), monday);

    expect(slots[0].startsAt.startsWith("2026-11-17")).toBe(true);
    expect(new Date(slots[0].endsAt).getTime() - new Date(slots[0].startsAt).getTime()).toBe(60 * 60_000);
  });

  it("applies the minimum notice", () => {
    const slots = bookingPreviewSlots(form({ minNoticeMinutes: 1440 }), monday);

    expect(new Date(slots[0].startsAt).getTime()).toBeGreaterThanOrEqual(monday.getTime() + 1440 * 60_000);
  });

  it("applies Bookable from and the blocked dates", () => {
    const slots = bookingPreviewSlots(form({ bookableFrom: "2026-11-18", blockedDates: ["2026-11-19"] }), monday);
    const days = new Set(slots.map((slot) => slot.startsAt.slice(0, 10)));

    expect(slots[0].startsAt.startsWith("2026-11-18")).toBe(true);
    expect(days.has("2026-11-19")).toBe(false);
    expect(days.has("2026-11-20")).toBe(true);
  });

  it("shows no slots instead of failing while the time zone is empty or unknown", () => {
    expect(bookingPreviewSlots(form({ timeZone: "" }), monday)).toEqual([]);
    expect(bookingPreviewSlots(form({ timeZone: "Mars/Base" }), monday)).toEqual([]);
  });
});
