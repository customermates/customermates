import type { RootStore } from "@/core/stores/root.store";
import type { BookingConflictCalendar } from "@/ee/calendar/booking.schema";

import { beforeEach, describe, expect, it, vi } from "vitest";

const bookingActions = vi.hoisted(() => ({
  saveBookingLinkAction: vi.fn(),
}));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/calendar/booking-actions", () => bookingActions);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DEFAULT_WORKING_HOURS } from "@/ee/calendar/working-hours";

import { BookingLinkModalStore, REMOVE_IMAGE } from "../booking-link-modal.store";
import { bookingLink } from "../../../../calendar/components/__tests__/booking-fixtures";

const OWNER = "30000000-0000-4000-8000-000000000001";
const HOST = "30000000-0000-4000-8000-000000000002";
const CALENDAR_OWNER = "10000000-0000-4000-8000-000000000001";
const CALENDAR_WEEKS = "10000000-0000-4000-8000-000000000002";
const CALENDAR_HOST = "10000000-0000-4000-8000-000000000003";

const rootStore = {
  userStore: { user: { id: OWNER }, can: () => true, canAccess: () => true },
  localeStore: { getTranslation: (key: string) => key },
  registerModalStore: vi.fn(),
} as unknown as RootStore;

function calendar(id: string, hostUserId: string, hostName: string, checked = true): BookingConflictCalendar {
  return {
    id,
    name: id === CALENDAR_WEEKS ? "Week numbers" : "Work",
    accountLabel: null,
    hostUserId,
    hostName,
    checked,
  };
}

function makeStore() {
  return new BookingLinkModalStore(rootStore);
}

beforeEach(() => {
  vi.clearAllMocks();
  bookingActions.saveBookingLinkAction.mockResolvedValue({ ok: true, data: bookingLink() });
});

describe("BookingLinkModalStore", () => {
  it("fills the form from a saved page, including appearance and availability", () => {
    const store = makeStore();
    store.start(
      bookingLink({
        nameShown: "custom",
        customName: "Acme Studio",
        imageShown: "uploaded",
        imageUrl: "/api/booking/image/key_abcdefghijklmnop",
        accentColor: "#0f62fe",
        bookableFrom: "2027-01-04",
        bookableUntil: "2027-02-26",
        blockedDates: ["2027-01-06"],
        excludedCalendarIds: [CALENDAR_WEEKS],
      }),
    );

    expect(store.form).toMatchObject({
      nameShown: "custom",
      customName: "Acme Studio",
      imageShown: "uploaded",
      imagePreviewUrl: "/api/booking/image/key_abcdefghijklmnop",
      imageUpload: "",
      accentColor: "#0f62fe",
      bookableFrom: "2027-01-04",
      bookableUntil: "2027-02-26",
      blockedDates: ["2027-01-06"],
      excludedCalendarIds: [CALENDAR_WEEKS],
    });
  });

  it("starts a new page with the default appearance and no availability limits", () => {
    const store = makeStore();
    store.start();

    expect(store.form).toMatchObject({
      nameShown: "hostAndWorkspace",
      imageShown: "workspaceLogo",
      customName: "",
      accentColor: "",
      bookableFrom: "",
      bookableUntil: "",
      blockedDates: [],
      excludedCalendarIds: [],
    });
  });

  it("groups the conflict calendars per host, the page owner first", () => {
    const store = makeStore();
    store.start(
      bookingLink({
        assignment: "roundRobin",
        hosts: [{ userId: HOST, name: "Hana Host", calendarName: "Work" }],
        conflictCalendars: [
          calendar(CALENDAR_HOST, HOST, "Hana Host"),
          calendar(CALENDAR_OWNER, OWNER, "Olga Owner"),
          calendar(CALENDAR_WEEKS, OWNER, "Olga Owner", false),
        ],
      }),
    );

    expect(
      store.conflictCalendarGroups.map((group) => [group.hostName, group.calendars.map((item) => item.id)]),
    ).toEqual([
      ["Olga Owner", [CALENDAR_OWNER, CALENDAR_WEEKS]],
      ["Hana Host", [CALENDAR_HOST]],
    ]);

    store.onChange("assignment", "single");

    expect(store.conflictCalendarGroups.map((group) => group.hostUserId)).toEqual([OWNER]);
  });

  it("unchecks and checks a conflict calendar", () => {
    const store = makeStore();
    store.start(bookingLink());

    store.toggleConflictCalendar(CALENDAR_WEEKS, false);
    expect(store.form.excludedCalendarIds).toEqual([CALENDAR_WEEKS]);

    store.toggleConflictCalendar(CALENDAR_WEEKS, true);
    expect(store.form.excludedCalendarIds).toEqual([]);
  });

  it("keeps blocked dates sorted, once each, and ignores anything that is not a calendar date", () => {
    const store = makeStore();
    store.start(bookingLink());

    store.addBlockedDate("2027-03-10");
    store.addBlockedDate("2027-03-02");
    store.addBlockedDate("2027-03-10");
    store.addBlockedDate("2027-02-30");
    store.addBlockedDate("10.03.2027");

    expect(store.form.blockedDates).toEqual(["2027-03-02", "2027-03-10"]);

    store.removeBlockedDate("2027-03-02");

    expect(store.form.blockedDates).toEqual(["2027-03-10"]);
  });

  it("drops the words at the hours of a day once these hours change, and only there", async () => {
    const wrong = { errors: [], items: [{ errors: [], properties: { end: { errors: ["The end is too early."] } } }] };
    const workingHours = { errors: [], properties: { monday: wrong, tuesday: wrong } };
    bookingActions.saveBookingLinkAction.mockResolvedValue({
      ok: false,
      error: { errors: [], properties: { workingHours } },
    });
    const store = makeStore();
    store.start(bookingLink());
    store.setHours("monday", 0, { start: "17:00", end: "09:00" });
    store.setHours("tuesday", 0, { start: "17:00", end: "09:00" });
    await store.onSubmit();
    expect(store.getError("workingHours.monday[0].end")).toEqual(["The end is too early."]);

    store.setDay("monday", false);
    store.setDay("monday", true);

    expect(store.getError("workingHours.monday[0].end")).toBeUndefined();
    expect(store.getError("workingHours.tuesday[0].end")).toEqual(["The end is too early."]);
  });

  it("keeps the other hours of a day when one of its times changes", async () => {
    const monday = [
      { start: "09:00", end: "12:00" },
      { start: "13:00", end: "17:00" },
    ];
    const store = makeStore();
    store.start(bookingLink({ workingHours: { ...DEFAULT_WORKING_HOURS, monday } }));

    store.setHours("monday", 0, { start: "08:30" });
    store.setHours("monday", 1, { end: "16:00" });
    await store.onSubmit();

    expect(bookingActions.saveBookingLinkAction.mock.calls[0]?.[0].workingHours).toEqual({
      ...DEFAULT_WORKING_HOURS,
      monday: [
        { start: "08:30", end: "12:00" },
        { start: "13:00", end: "16:00" },
      ],
    });
  });

  it("closes a day, and opens it with the usual hours", () => {
    const store = makeStore();
    store.start(bookingLink());

    store.setDay("monday", false);
    expect(store.form.workingHours.monday).toEqual([]);

    store.setDay("monday", true);
    expect(store.form.workingHours.monday).toEqual(DEFAULT_WORKING_HOURS.monday);
  });

  it("sends an uploaded image, and null after the image is removed", async () => {
    const store = makeStore();
    store.start(bookingLink({ imageShown: "uploaded", imageUrl: "/api/booking/image/key_abcdefghijklmnop" }));

    store.setImage("iVBORw0KGgo=", "data:image/png;base64,iVBORw0KGgo=");
    expect(store.form).toMatchObject({ imageShown: "uploaded", imagePreviewUrl: "data:image/png;base64,iVBORw0KGgo=" });
    await store.onSubmit();

    expect(bookingActions.saveBookingLinkAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ imageShown: "uploaded", image: "iVBORw0KGgo=" }),
    );

    store.start(bookingLink({ imageShown: "uploaded", imageUrl: "/api/booking/image/key_abcdefghijklmnop" }));
    store.removeImage();
    expect(store.form).toMatchObject({ imageUpload: REMOVE_IMAGE, imagePreviewUrl: "", imageShown: "workspaceLogo" });
    await store.onSubmit();

    expect(bookingActions.saveBookingLinkAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ imageShown: "workspaceLogo", image: null }),
    );
  });

  it("leaves the stored image alone when it was not changed", async () => {
    const store = makeStore();
    store.start(bookingLink({ imageShown: "uploaded", imageUrl: "/api/booking/image/key_abcdefghijklmnop" }));

    await store.onSubmit();

    expect(bookingActions.saveBookingLinkAction.mock.calls[0]?.[0]).not.toHaveProperty("image");
  });
});
