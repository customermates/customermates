import type { Root } from "react-dom/client";
import type { PublicManagedBooking } from "@/ee/calendar/booking.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  readSlots: vi.fn(),
  reschedule: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => "en",
}));
vi.mock("@/app/[locale]/(visitor)/book/[token]/actions", () => ({
  readPublicBookingManageSlotsAction: harness.readSlots,
  reschedulePublicBookingAction: harness.reschedule,
  cancelPublicBookingAction: harness.cancel,
}));
vi.mock("@/components/ui/calendar", () => ({ Calendar: () => createElement("div", { "data-day-picker": "" }) }));
vi.mock("@/components/public-form/made-with-badge", () => ({ MadeWithBadge: () => null }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: ({ children }: { children: unknown }) => children }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));
vi.mock(import("@/core/utils/time-zone"), async (importOriginal) => ({
  ...(await importOriginal()),
  browserTimeZone: () => "UTC",
}));

import { PublicBookingManageView } from "../public-booking-manage-view";

const OLD_START = "2026-11-20T12:00:00.000Z";
const NEW_START = "2026-11-20T13:00:00.000Z";

const BOOKING: PublicManagedBooking = {
  title: "Intro call",
  hostName: "Test User",
  identity: { primary: "Test User", secondary: "Acme", image: { kind: "initials", name: "Test User" } },
  showDuration: true,
  inviteeName: "Vera Visitor",
  startsAt: OLD_START,
  endsAt: "2026-11-20T12:30:00.000Z",
  durationMinutes: 30,
  horizonDays: 30,
  horizonEndsAt: "2026-12-16T10:00:00.000Z",
  state: "upcoming",
  cancelledByHost: false,
  cancelReason: null,
  canCancel: true,
  canReschedule: true,
  bookAgainToken: "tok_abcdefghijklmnop",
  brand: null,
};

let container: HTMLDivElement;
let root: Root;

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const click = async (selector: string) => {
  await act(async () => {
    container.querySelector<HTMLButtonElement>(selector)?.click();
    await Promise.resolve();
  });
  await settle();
};
const when = () => container.querySelector("[data-booking-when]")?.textContent ?? "";

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PublicBookingManageView", () => {
  it("keeps the moved time after a reschedule and on the cancel confirmation that follows", async () => {
    harness.readSlots.mockResolvedValue({
      status: "available",
      timeZone: "UTC",
      slots: [{ startsAt: NEW_START, endsAt: "2026-11-20T13:30:00.000Z" }],
      nextFrom: null,
    });
    harness.reschedule.mockResolvedValue({
      status: "rescheduled",
      startsAt: NEW_START,
      endsAt: "2026-11-20T13:30:00.000Z",
    });
    harness.cancel.mockResolvedValue({ status: "cancelled" });

    await act(async () => {
      root.render(createElement(PublicBookingManageView, { booking: BOOKING, manageToken: "manage_abcdefghijklmnop" }));
      await Promise.resolve();
    });
    await settle();
    expect(when()).toContain("12:00 PM");

    await click("[data-booking-reschedule]");
    await click("[data-booking-slots] button");
    await click("[data-booking-reschedule-confirm]");

    expect(harness.reschedule).toHaveBeenCalledWith({
      manageToken: "manage_abcdefghijklmnop",
      startsAt: NEW_START,
      timeZone: "UTC",
    });
    expect(when()).toContain("1:00 PM");

    await click("[data-booking-cancel]");
    await click("[data-booking-cancel-confirm]");

    expect(container.querySelector('[data-booking-manage="cancelled"]')).not.toBeNull();
    expect(when()).toContain("1:00 PM");
    expect(when()).not.toContain("12:00 PM");
  });

  it("keeps the cursor in the reason while the booking is cancelled", async () => {
    harness.cancel.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      root.render(createElement(PublicBookingManageView, { booking: BOOKING, manageToken: "manage_abcdefghijklmnop" }));
      await Promise.resolve();
    });
    await click("[data-booking-cancel]");
    await click("[data-booking-cancel-confirm]");

    const reason = container.querySelector<HTMLTextAreaElement>("#booking-cancel-reason");
    expect([reason?.disabled, reason?.readOnly]).toEqual([false, true]);
  });
});
