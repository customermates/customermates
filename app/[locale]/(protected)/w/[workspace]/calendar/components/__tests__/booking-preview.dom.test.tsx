import type { Root } from "react-dom/client";
import type { BookingSetup } from "@/ee/calendar/booking-setup";
import type { PublicBookingPage } from "@/ee/calendar/booking.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  locale: "en",
  rootStore: null as unknown,
  readSlots: vi.fn(),
  submit: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => harness.locale,
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/app/[locale]/(visitor)/book/[token]/actions", () => ({
  readPublicBookingSlotsAction: harness.readSlots,
  submitPublicBookingAction: harness.submit,
}));
vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({
    startMonth,
    endMonth,
    onMonthChange,
  }: {
    startMonth?: Date;
    endMonth?: Date;
    onMonthChange?: (month: Date) => void;
  }) =>
    createElement(
      "div",
      {
        "data-day-picker": "",
        "data-start-month": startMonth?.toISOString(),
        "data-end-month": endMonth?.toISOString(),
      },
      createElement("button", {
        type: "button",
        "data-later-month": "",
        onClick: () => onMonthChange?.(new Date(Date.now() + 70 * 86_400_000)),
      }),
    ),
}));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));

import { BookingPreview } from "../booking/booking-preview";
import { PublicBookingView } from "@/app/[locale]/(visitor)/book/[token]/public-booking-view";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { DEFAULT_WORKING_HOURS } from "@/ee/calendar/working-hours";

import { READY_SETUP, bookingForm } from "./booking-fixtures";

let container: HTMLDivElement;
let root: Root;
let modal: { form: ReturnType<typeof bookingForm>; setup: BookingSetup };

async function renderPreview(setup: BookingSetup = READY_SETUP) {
  modal = observable({ form: bookingForm(), setup });
  harness.rootStore = {
    bookingLinkModalStore: modal,
    userStore: { user: { firstName: "Test", lastName: "User", avatarUrl: null } },
    workspacesStore: { current: { name: "Acme" } },
  };
  await act(async () => {
    root.render(createElement(BookingPreview));
    await Promise.resolve();
  });
}

const title = () => container.querySelector("#public-booking-title")?.textContent;
const slotButtons = () => [...container.querySelectorAll<HTMLButtonElement>("[data-booking-slots] button")];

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

describe("BookingPreview", () => {
  it("renders the public booking view read-only with the host, the title and the length of the draft", async () => {
    await renderPreview();

    expect(container.querySelector("[data-booking-preview-pane]")).not.toBeNull();
    expect(container.querySelector("[data-booking-preview]")).not.toBeNull();
    expect(container.querySelector("#public-booking")).toBeNull();
    expect(container.querySelector("#public-booking-badge")).toBeNull();
    expect(title()).toBe("Intro call");
    expect(container.textContent).toContain("Test User");
    expect(container.textContent).toContain('PublicBooking.minutes:{"minutes":30}');
  });

  it("shows neither a logo nor an accent colour in the preview without a brand", async () => {
    await renderPreview();

    expect(container.querySelector("[data-brand-logo]")).toBeNull();
    expect(container.querySelector<HTMLElement>("[data-booking-preview]")?.getAttribute("style")).toBeNull();
  });

  it("shows the workspace's logo and accent colour in the preview", async () => {
    await renderPreview({
      ...READY_SETUP,
      brand: { accentColor: "#1d4ed8", logoUrl: "/api/brand/logo/logo_key_abcdefghijkl" },
    });
    const frame = container.querySelector<HTMLElement>("[data-booking-preview]");
    expect(container.querySelector('aside img[data-booking-image="logo"]')?.getAttribute("src")).toBe(
      "/api/brand/logo/logo_key_abcdefghijkl",
    );
    expect(container.querySelector<HTMLImageElement>('aside img[data-booking-image="logo"]')?.alt).toBe("Acme");
    expect(frame?.style.getPropertyValue("--primary")).toBe("#1d4ed8");
    expect(frame?.style.getPropertyValue("--primary-foreground")).toBe("white");
  });

  it("offers the slots computed from the working hours and never asks the server for any", async () => {
    await renderPreview();

    expect(slotButtons().length).toBeGreaterThan(0);
    expect(harness.readSlots).not.toHaveBeenCalled();
  });

  it("follows the draft as it changes: the title and the closed days", async () => {
    await renderPreview();

    act(() => {
      runInAction(() => {
        modal.form.title = "Product demo";
      });
    });
    expect(title()).toBe("Product demo");

    act(() => {
      runInAction(() => {
        modal.form.title = "  ";
      });
    });
    expect(title()).toBe("Booking.pagePreviewTitle");

    act(() => {
      runInAction(() => {
        modal.form.workingHours = Object.fromEntries(
          Object.keys(DEFAULT_WORKING_HOURS).map((day) => [day, []]),
        ) as unknown as typeof modal.form.workingHours;
      });
    });
    expect(container.textContent).toContain("PublicBooking.noSlots");
    expect(slotButtons()).toHaveLength(0);
  });

  it("shows the visitor form after picking a time but keeps it read-only and sends nothing", async () => {
    await renderPreview();

    act(() => {
      slotButtons()[0].click();
    });
    const form = container.querySelector<HTMLElement>("[data-booking-form]");
    expect(form).not.toBeNull();
    expect(form?.tagName).toBe("DIV");
    expect(container.querySelector("form")).toBeNull();
    expect(form?.querySelector<HTMLInputElement>("#booking-name")?.disabled).toBe(true);
    expect(form?.querySelector<HTMLInputElement>("#booking-email")?.disabled).toBe(true);
    expect(form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);

    act(() => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(harness.submit).not.toHaveBeenCalled();
  });
});

describe("PublicBookingView on the live page", () => {
  const DAY_MS = 86_400_000;
  const LIVE_PAGE: PublicBookingPage = {
    title: "Intro call",
    description: null,
    durationMinutes: 30,
    horizonDays: 90,
    horizonEndsAt: "2027-02-08T09:00:00.000Z",
    timeZone: "UTC",
    identity: { primary: "Test User", secondary: "Acme", image: { kind: "initials", name: "Test User" } },
    showDuration: true,
    video: null,
    questions: [],
    renderToken: "render",
    brand: null,
  };
  const VISITOR = { "booking-name": "Vera Visitor", "booking-email": "vera.visitor@synthetic.test" };
  const BRAND = { accentColor: "#fde047", logoUrl: "/api/brand/logo/logo_key_abcdefghijkl" };
  const LOGO_IDENTITY = {
    ...LIVE_PAGE.identity,
    image: { kind: "image" as const, url: BRAND.logoUrl, shape: "logo" as const, alt: "Acme" },
  };
  const slotIn = (days: number) => {
    const startsAt = new Date(Date.now() + days * DAY_MS).toISOString();
    return { startsAt, endsAt: new Date(Date.parse(startsAt) + 30 * 60_000).toISOString() };
  };
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  let navigationGuard: NavigationGuardController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-10T09:00:00.000Z") });
    navigationGuard = new NavigationGuardController();
    harness.rootStore = { navigationGuard };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderLive(page: PublicBookingPage = LIVE_PAGE) {
    await act(async () => {
      root.render(createElement(PublicBookingView, { page, token: "tok_abcdefghijklmnop" }));
      await Promise.resolve();
    });
    await settle();
  }

  function enter(values: Record<string, string>) {
    for (const [id, value] of Object.entries(values)) {
      act(() => {
        const input = container.querySelector<HTMLInputElement>(`#${id}`);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
        input?.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
  }

  async function book() {
    act(() => container.querySelector<HTMLFormElement>("[data-booking-form]")?.requestSubmit());
    await settle();
  }

  it("looks as before without a brand: the initials, and the app's own primary colour", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    await renderLive();

    const frame = container.querySelector<HTMLElement>("#public-booking");
    expect(container.querySelector("[data-brand-logo]")).toBeNull();
    expect(container.querySelector('aside [data-slot="avatar"]')).not.toBeNull();
    expect(frame?.getAttribute("style")).toBeNull();
    expect(frame?.hasAttribute("data-brand-accent")).toBe(false);
  });

  it("shows the workspace's logo instead of the initials and sets the accent colour on the frame only", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    await renderLive({ ...LIVE_PAGE, brand: BRAND, identity: LOGO_IDENTITY });

    const frame = container.querySelector<HTMLElement>("#public-booking");
    const logo = container.querySelector<HTMLImageElement>('aside img[data-booking-image="logo"]');
    expect(logo?.getAttribute("src")).toBe(BRAND.logoUrl);
    expect(logo?.alt).toBe("Acme");
    expect(container.querySelector('aside [data-slot="avatar"]')).toBeNull();
    expect(container.querySelector("aside [data-booking-name]")?.textContent).toBe("Test User");
    expect(container.querySelector("aside [data-booking-identity]")?.textContent).toContain("Acme");
    expect(frame?.dataset.brandAccent).toBe("#fde047");
    expect(frame?.style.getPropertyValue("--primary")).toBe("#fde047");
    expect(frame?.style.getPropertyValue("--primary-foreground")).toBe("black");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
  });

  it("shows the badge on the live page", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    await renderLive();

    expect(container.querySelector("#public-booking-badge")).not.toBeNull();
  });

  it("keeps the logo and the accent colour on the confirmation", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    harness.submit.mockResolvedValue({
      status: "booked",
      startsAt: slotIn(2).startsAt,
      endsAt: slotIn(2).endsAt,
      conferenceUrl: null,
      title: "Intro call",
      hostName: "Test User",
      manageUrl: null,
      successMessage: null,
    });
    await renderLive({ ...LIVE_PAGE, identity: LOGO_IDENTITY, brand: { ...BRAND, accentColor: "#1d4ed8" } });
    act(() => slotButtons()[0].click());
    enter(VISITOR);
    await book();

    const frame = container.querySelector<HTMLElement>("#public-booking");
    expect(container.querySelector("[data-booking-confirmed] img[data-booking-image]")?.getAttribute("src")).toBe(
      BRAND.logoUrl,
    );
    expect(frame?.style.getPropertyValue("--primary")).toBe("#1d4ed8");
    expect(frame?.style.getPropertyValue("--primary-foreground")).toBe("white");
  });

  it("loads the first range, then the later ranges once the visitor moves to a month beyond it", async () => {
    const second = new Date(Date.now() + 31 * DAY_MS).toISOString();
    const third = new Date(Date.now() + 62 * DAY_MS).toISOString();
    harness.readSlots
      .mockResolvedValueOnce({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: second })
      .mockResolvedValueOnce({ status: "available", timeZone: "UTC", slots: [slotIn(40)], nextFrom: third })
      .mockResolvedValueOnce({ status: "available", timeZone: "UTC", slots: [slotIn(75)], nextFrom: null });

    await renderLive();

    expect(harness.readSlots).toHaveBeenCalledExactlyOnceWith({ token: "tok_abcdefghijklmnop", days: 31 });
    expect(slotButtons()).toHaveLength(1);
    const lastMonth = new Date(container.querySelector<HTMLElement>("[data-day-picker]")?.dataset.endMonth ?? "");
    expect([lastMonth.getFullYear(), lastMonth.getMonth(), lastMonth.getDate()]).toEqual([2027, 1, 1]);

    act(() => container.querySelector<HTMLButtonElement>("[data-later-month]")?.click());
    await settle();

    expect(harness.readSlots.mock.calls.map(([input]) => input.from)).toEqual([undefined, second, third]);
    expect(container.querySelector("[data-booking-calendar]")?.getAttribute("aria-busy")).toBe("false");
  });

  it.each([
    ["2027-01-01T05:00:00.000Z", "Pacific/Honolulu", "2027-02-01T05:00:00.000Z", [2026, 12], [2027, 1]],
    ["2026-12-31T12:00:00.000Z", "Pacific/Auckland", "2027-01-31T12:00:00.000Z", [2027, 1], [2027, 2]],
  ])("runs at %s from the first to the last month it is in %s", async (now, timeZone, horizonEndsAt, first, last) => {
    vi.setSystemTime(new Date(now));
    await act(async () => {
      root.render(
        createElement(PublicBookingView, {
          page: { ...LIVE_PAGE, horizonEndsAt },
          token: "tok_abcdefghijklmnop",
          preview: { slots: [slotIn(1 / 24)], timeZone },
        }),
      );
      await Promise.resolve();
    });

    const { startMonth, endMonth } = container.querySelector<HTMLElement>("[data-day-picker]")?.dataset ?? {};
    const months = [startMonth, endMonth].map((iso) => {
      const month = new Date(iso ?? "");
      return [month.getFullYear(), month.getMonth() + 1];
    });
    expect(months).toEqual([first, last]);
  });

  it("keeps looking in later ranges when the first weeks have no free time", async () => {
    const second = new Date(Date.now() + 31 * DAY_MS).toISOString();
    harness.readSlots
      .mockResolvedValueOnce({ status: "available", timeZone: "UTC", slots: [], nextFrom: second })
      .mockResolvedValueOnce({ status: "available", timeZone: "UTC", slots: [slotIn(45)], nextFrom: null });

    await renderLive();

    expect(harness.readSlots).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("PublicBooking.noSlots");
    expect(slotButtons()).toHaveLength(1);
  });

  it("submits through a real form on the live page", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    await renderLive();

    act(() => slotButtons()[0].click());

    expect(container.querySelector("[data-booking-form]")?.tagName).toBe("FORM");
  });

  it("replaces the calendar with the form once a time is chosen, shows the time beside it, and goes back", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    await renderLive();

    expect(container.querySelector("aside [data-booking-when]")).toBeNull();
    act(() => slotButtons()[0].click());

    expect(container.querySelector("[data-booking-calendar]")?.closest(".hidden")).not.toBeNull();
    expect(container.querySelector("[data-booking-slots]")?.closest(".hidden")).not.toBeNull();
    expect(container.querySelector("aside #public-booking-title")?.textContent).toBe("Intro call");
    expect(container.querySelector("aside [data-booking-when]")).not.toBeNull();

    act(() => container.querySelector<HTMLButtonElement>("[data-booking-back]")?.click());

    expect(container.querySelector("[data-booking-form]")).toBeNull();
    expect(container.querySelector("[data-booking-calendar]")?.closest(".hidden")).toBeNull();
    expect(container.querySelector("aside [data-booking-when]")).toBeNull();
    expect(slotButtons()).toHaveLength(1);
  });

  it("confirms with the host who takes the meeting and the private link to change it", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    harness.submit.mockResolvedValue({
      status: "booked",
      startsAt: slotIn(2).startsAt,
      endsAt: slotIn(2).endsAt,
      conferenceUrl: null,
      title: "Intro call",
      hostName: "Ana Host",
      manageUrl: "https://app.example.com/book/manage/manage_abcdefghijklmnop",
      successMessage: null,
    });
    await renderLive();
    act(() => slotButtons()[0].click());
    enter(VISITOR);
    await book();

    expect(harness.submit).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-booking-confirmed]")?.textContent).toContain(
      'PublicBooking.with:{"host":"Ana Host"}',
    );
    expect(container.querySelector<HTMLAnchorElement>("[data-booking-manage-link]")?.href).toBe(
      "https://app.example.com/book/manage/manage_abcdefghijklmnop",
    );
  });

  it("leaves the manage link out when the page does not let visitors change bookings", async () => {
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    harness.submit.mockResolvedValue({
      status: "booked",
      startsAt: slotIn(2).startsAt,
      endsAt: slotIn(2).endsAt,
      conferenceUrl: null,
      title: "Intro call",
      hostName: "Test User",
      manageUrl: null,
      successMessage: null,
    });
    await renderLive();
    act(() => slotButtons()[0].click());
    enter(VISITOR);
    await book();

    expect(container.querySelector("[data-booking-confirmed]")).not.toBeNull();
    expect(container.querySelector("[data-booking-manage-link]")).toBeNull();
  });

  it("holds a refresh of the page from the chosen time to the confirmation", async () => {
    const refreshed = () => {
      const refresh = vi.fn();
      act(() => navigationGuard.requestRouteRefreshWhenSafe(refresh));
      return refresh.mock.calls.length > 0;
    };
    harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
    harness.submit.mockResolvedValue({
      status: "booked",
      startsAt: slotIn(2).startsAt,
      endsAt: slotIn(2).endsAt,
      conferenceUrl: null,
      title: "Intro call",
      hostName: "Test User",
      manageUrl: null,
      successMessage: null,
    });
    await renderLive();
    expect(refreshed()).toBe(true);

    act(() => slotButtons()[0].click());
    expect(refreshed()).toBe(false);

    enter(VISITOR);
    act(() => container.querySelector<HTMLButtonElement>("[data-booking-back]")?.click());
    expect(refreshed()).toBe(false);

    act(() => slotButtons()[0].click());
    await book();
    expect(container.querySelector("[data-booking-confirmed]")).not.toBeNull();
    expect(refreshed()).toBe(false);
  });

  describe("an amount a visitor types", () => {
    const budget: PublicBookingPage["questions"][number] = {
      fieldId: "budget",
      label: "Budget",
      helpText: null,
      required: true,
      valueType: "currency",
      multiple: false,
      options: [],
      currency: "EUR",
    };

    afterEach(() => {
      harness.locale = "en";
    });

    it.each([
      { locale: "de", typed: "12.500", sent: "12500" },
      { locale: "de", typed: "12.500,50", sent: "12500.50" },
      { locale: "en", typed: "12,500.50", sent: "12500.50" },
      { locale: "en", typed: "a few", sent: "a few" },
    ])("reads $typed on the $locale page as $sent", async ({ locale, typed, sent }) => {
      harness.locale = locale;
      harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
      harness.submit.mockResolvedValue({ status: "unavailable" });
      await renderLive({ ...LIVE_PAGE, questions: [budget] });
      act(() => slotButtons()[0].click());
      enter({ ...VISITOR, "public-form-field-budget": typed });
      await book();

      expect(harness.submit).toHaveBeenCalledOnce();
      expect(harness.submit.mock.calls[0][0].answers).toEqual({ budget: sent });
    });
  });

  describe("what a visitor has to enter", () => {
    const topic: PublicBookingPage["questions"][number] = {
      fieldId: "topic",
      label: "Topic",
      helpText: null,
      required: true,
      valueType: "text",
      multiple: false,
      options: [],
      currency: null,
    };
    const words = (id: string) => container.querySelector(`#${id}-error`)?.textContent;
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

    beforeEach(async () => {
      HTMLElement.prototype.scrollIntoView = vi.fn();
      harness.readSlots.mockResolvedValue({ status: "available", timeZone: "UTC", slots: [slotIn(2)], nextFrom: null });
      await renderLive({ ...LIVE_PAGE, questions: [topic] });
      act(() => slotButtons()[0].click());
    });

    it("names everything that is missing at its field, in the words of the page, and sends nothing", async () => {
      enter({ "booking-name": "  " });
      await book();
      await nextFrame();

      expect(words("booking-name")).toBe("PublicForm.errors.required");
      expect(words("booking-email")).toBe("PublicForm.errors.required");
      expect(words("public-form-field-topic")).toBe("PublicForm.errors.required");
      expect(document.activeElement?.id).toBe("booking-name");
      expect(harness.submit).not.toHaveBeenCalled();
    });

    it("names what the server does not take at its field and goes there", async () => {
      harness.submit.mockResolvedValue({ status: "invalid", fields: ["email", "topic"] });
      enter({ ...VISITOR, "booking-email": "vera", "public-form-field-topic": "Prices" });
      await book();
      await nextFrame();

      expect(harness.submit).toHaveBeenCalledOnce();
      expect(words("booking-name")).toBeUndefined();
      expect(words("booking-email")).toBe("PublicForm.errors.email");
      expect(words("public-form-field-topic")).toBe("PublicForm.errors.invalid");
      expect(document.activeElement?.id).toBe("booking-email");
    });
  });
});
