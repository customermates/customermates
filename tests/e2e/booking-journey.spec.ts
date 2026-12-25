import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";

import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { appPath, publicPath } from "./app-paths";
import { addBooking, addCalendar, connectCalendarAccount, addBookingPage as seedBookingPage } from "./booking-pages";
import { collectPageErrors, expect, test } from "./fixtures";
import { openItemMenu } from "./item-actions";
import { trackPageRefreshes } from "./page-refreshes";
import { walkPopover } from "./popover-keyboard";
import { serverActionIds } from "./server-actions";
import { seedLocalCalendarEvent } from "./local-calendar-provider.mjs";
import { localE2eEnvironment } from "./local-environment";
import { emailLanguage, emailLinks, emailText, sentEmailsTo } from "./transactional-mail";
import { anonymous } from "./view-sharing-helpers";
import { addAdministrator, clickHydrated, e2eAppMode, expectHydrated } from "./workspace-switching";

test.skip(
  e2eAppMode() === "self-hosted",
  "Booking pages use the hosted calendar connection and exist on Customermates Cloud only",
);

const EVERY_DAY = Object.fromEntries(
  ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [
    day,
    [{ start: "00:00", end: "23:59" }],
  ]),
);

function noticeUntilNextFullDay(now = new Date()) {
  const opens = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8));
  while (opens.getTime() - now.getTime() < 65 * 60_000) opens.setUTCDate(opens.getUTCDate() + 1);
  return Math.floor((opens.getTime() - now.getTime()) / 60_000) - 5;
}

// A booking sent sooner than two seconds after the page was rendered counts as automated and is refused.
async function confirmLikeAPerson(page: Page) {
  await page.waitForTimeout(2200);
  await page.getByRole("button", { name: "Confirm booking", exact: true }).click();
}

// Booking limits count per visitor address; each journey books as its own visitor.
async function asOwnVisitor(page: Page) {
  const octet = () => 1 + Math.floor(Math.random() * 250);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}` });
}

async function connectCalendar(database: Client, owner: { companyId: string; userId: string }, email: string) {
  return (await connectCalendarAccount(database, owner, email)).calendarId;
}

function addBookingPage(
  database: Client,
  owner: { companyId: string; userId: string },
  calendarId: string,
  options: { title: string; assignment?: "single" | "roundRobin" } = { title: "Intro call" },
) {
  return seedBookingPage(database, owner, calendarId, {
    ...options,
    minNoticeMinutes: noticeUntilNextFullDay(),
    horizonDays: 30,
    workingHours: EVERY_DAY,
  });
}

async function bookingOf(database: Client, bookingLinkId: string) {
  const result = await database.query<{
    id: string;
    status: string;
    hostUserId: string;
    startsAt: Date;
    cancelledBy: string | null;
    cancelReason: string | null;
    rescheduledAt: Date | null;
    calendarEventId: string | null;
  }>(
    'SELECT id,status,"hostUserId","startsAt","cancelledBy","cancelReason","rescheduledAt","calendarEventId" FROM "Booking" WHERE "bookingLinkId"=$1 ORDER BY "createdAt" DESC LIMIT 1',
    [bookingLinkId],
  );
  return result.rows[0];
}

test("a visitor books a time, moves it and cancels it through the private link", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await asOwnVisitor(page);
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId);

  await page.goto(publicPath(`/book/${link.token}`));
  await expect(page.locator("#public-booking-title")).toHaveText("Intro call");
  await expect(page.locator("#public-booking-badge")).toBeVisible();
  const firstTime = page.locator("[data-booking-slots] button").first();
  await clickHydrated(firstTime);
  await expect(page.locator("[data-booking-when]")).toBeVisible();
  await page.locator("#booking-name").fill("Vera Visitor");
  await page.locator("#booking-email").fill("vera.visitor@synthetic.test");
  await confirmLikeAPerson(page);

  const confirmed = page.locator("[data-booking-confirmed]");
  await expect(confirmed).toContainText("You are booked");
  await expect(confirmed).toContainText("Intro call");
  const booked = await bookingOf(database, link.id);
  expect(booked).toMatchObject({ status: "confirmed", hostUserId: workspace.userId, cancelledBy: null });
  expect(booked.calendarEventId).not.toBeNull();
  const event = await database.query<{ description: string | null; status: string }>(
    'SELECT description,status FROM "CalendarEvent" WHERE id=$1',
    [booked.calendarEventId],
  );
  expect(event.rows[0].description).toMatch(/Cancel or reschedule: http.*\/book\/manage\/[A-Za-z0-9_-]{16,}/u);

  await confirmed.locator("[data-booking-manage-link]").click();
  await expect(page).toHaveURL(/\/book\/manage\/[A-Za-z0-9_-]{16,}$/u);
  await expect(page.locator('[data-booking-manage="upcoming"]')).toContainText("Intro call");

  await clickHydrated(page.locator("[data-booking-reschedule]"));
  await pickLaterDay(page.locator("[data-booking-calendar]"));
  await page.locator("[data-booking-slots] button").last().click();
  await page.locator("[data-booking-reschedule-confirm]").click();
  await expect(page.locator('[data-booking-manage="upcoming"]')).toContainText("The booking is moved");
  const moved = await bookingOf(database, link.id);
  expect(moved.status).toBe("confirmed");
  expect(moved.rescheduledAt).not.toBeNull();
  expect(moved.startsAt.getTime()).not.toBe(booked.startsAt.getTime());
  const movedEvent = await database.query<{ startsAt: Date }>('SELECT "startsAt" FROM "CalendarEvent" WHERE id=$1', [
    booked.calendarEventId,
  ]);
  expect(movedEvent.rows[0].startsAt.getTime()).toBe(moved.startsAt.getTime());
  const movedWhen = await page.locator("[data-booking-when]").innerText();
  const bookedWhen = await page.evaluate(
    (iso) => new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short" }).format(new Date(iso)),
    booked.startsAt.toISOString(),
  );
  expect(movedWhen).not.toBe(bookedWhen);

  await page.locator("[data-booking-cancel]").click();
  await page.locator("#booking-cancel-reason").fill("Something came up");
  await page.locator("[data-booking-cancel-confirm]").click();
  await expect(page.locator('[data-booking-manage="cancelled"]')).toContainText("The booking is cancelled");
  // The confirmation of a cancel right after a move shows the moved time, not the time first booked.
  await expect(page.locator("[data-booking-when]")).toHaveText(movedWhen);
  const cancelled = await bookingOf(database, link.id);
  expect(cancelled).toMatchObject({ status: "cancelled", cancelledBy: "invitee", cancelReason: "Something came up" });
  const cancelledEvent = await database.query<{ status: string }>('SELECT status FROM "CalendarEvent" WHERE id=$1', [
    booked.calendarEventId,
  ]);
  expect(cancelledEvent.rows[0].status).toBe("cancelled");

  const notices = await database.query<{ title: string }>(
    'SELECT title FROM "Notification" WHERE "companyId"=$1 AND "userId"=$2 ORDER BY "createdAt"',
    [workspace.companyId, workspace.userId],
  );
  expect(notices.rows.map((row) => row.title)).toEqual([
    "Vera Visitor booked a meeting",
    "Vera Visitor rescheduled a meeting",
    "Vera Visitor cancelled a meeting",
  ]);

  await page.reload();
  await expect(page.locator('[data-booking-manage="cancelled"]')).toContainText("This booking was cancelled.");
  await expect(page.locator("[data-booking-cancel]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a booking link pasted at the end of a sentence opens the booking page in every language", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId);

  // A messenger takes the full stop or closing bracket after a pasted link into it. Each link is opened the way its
  // recipient opens it: signed out, in a page of its own, so no request of an earlier page is still running.
  for (const [locale, punctuation] of [
    ["en", "."],
    ["de", ")."],
  ] as const) {
    const visitor = await anonymous(browser, testInfo);
    const clean = publicPath(`/book/${link.token}`, locale);
    const response = await visitor.page.goto(`${clean}${punctuation}`);
    expect(response?.status()).toBe(200);
    expect(new URL(visitor.page.url()).pathname).toBe(clean);
    await expect(visitor.page.locator("#public-booking-title")).toHaveText("Intro call");
    await expect(visitor.page.locator("[data-booking-calendar]")).toHaveAttribute("aria-busy", "false");
    await visitor.close();
    expect(visitor.errors).toEqual([]);
  }
});

async function bookAs(page: Page, token: string, name: string, email: string) {
  await asOwnVisitor(page);
  await page.goto(publicPath(`/book/${token}`));
  await clickHydrated(page.locator("[data-booking-slots] button").first());
  await page.locator("#booking-name").fill(name);
  await page.locator("#booking-email").fill(email);
  await confirmLikeAPerson(page);
  const manageUrl = await page.locator("[data-booking-confirmed] [data-booking-manage-link]").getAttribute("href");
  if (!manageUrl) throw new Error("The booking has no manage link.");
  return manageUrl;
}

// The first free day can hold only a few times late in the evening; any later day is a whole free day.
async function pickLaterDay(calendar: Locator) {
  await expect(calendar).toHaveAttribute("aria-busy", "false");
  const firstDay = await calendar.locator('button[data-day][data-selected-single="true"]').getAttribute("data-day");
  if (!firstDay) throw new Error("The slot picker did not select its first free day.");
  const laterDay = async () =>
    (
      await calendar
        .locator('button[data-day]:not([disabled]):not([aria-disabled="true"])')
        .evaluateAll((days) => days.map((day) => day.getAttribute("data-day") ?? ""))
    ).find((day) => day > firstDay) ?? null;
  let day = await laterDay();
  if (!day) {
    await calendar.locator("button.rdp-button_next").click();
    await expect.poll(laterDay).not.toBeNull();
    day = await laterDay();
  }
  const button = calendar.locator(`button[data-day="${day}"]`);
  await button.click();
  await expect(button).toHaveAttribute("data-selected-single", "true");
}

async function bookingFor(database: Client, email: string) {
  const result = await database.query<{
    status: string;
    startsAt: Date;
    cancelledBy: string | null;
    cancelReason: string | null;
    rescheduledAt: Date | null;
    calendarEventId: string | null;
  }>(
    'SELECT status,"startsAt","cancelledBy","cancelReason","rescheduledAt","calendarEventId" FROM "Booking" WHERE "inviteeEmail"=$1',
    [email],
  );
  return result.rows[0];
}

test("the host cancels one booking with a reason and moves another from the booking panel, and each visitor sees it and gets an email", async ({
  page,
  database,
  workspace,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  const hostActions = englishMessages.Booking.hostActions;
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId);
  const caraEmail = `cara-${randomUUID()}@synthetic.test`;
  const monaEmail = `mona-${randomUUID()}@synthetic.test`;
  const caraManage = await bookAs(page, link.token, "Cara Cancel", caraEmail);
  const monaManage = await bookAs(page, link.token, "Mona Move", monaEmail);
  const monaBooked = await bookingFor(database, monaEmail);
  // Cancelling and moving a booking each refresh the calendar's server data; leaving the calendar while a refresh is
  // open makes Firefox abort the next page load.
  const refreshes = trackPageRefreshes(page);

  await page.goto(monaManage);
  const when = page.locator('[data-booking-manage="upcoming"] [data-booking-when]');
  await expect(when).toBeVisible();
  const whenBooked = await when.innerText();

  await page.goto(appPath(workspace.slug, "/calendar?panel=booking"));
  const upcoming = page.locator("[data-booking-panel] [data-booking-upcoming-item]");
  await expect(upcoming).toHaveCount(2);
  const cara = upcoming.filter({ hasText: "Cara Cancel" });
  const mona = upcoming.filter({ hasText: "Mona Move" });

  await openItemMenu(page, cara.locator("[data-item-actions-trigger]"));
  await page.locator("[data-booking-host-cancel]").click();
  const confirm = page.locator('[data-slot="confirm-dialog"]');
  await expect(confirm).toContainText(hostActions.cancelTitle.replace("{name}", "Cara Cancel"));
  await confirm.locator("[data-booking-host-cancel-reason]").fill("Out sick");
  await confirm.getByRole("button", { name: hostActions.cancelConfirm, exact: true }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: hostActions.cancelled.replace("{name}", "Cara Cancel") }),
  ).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(cara).toHaveCount(0);
  const cancelled = await bookingFor(database, caraEmail);
  expect(cancelled).toMatchObject({ status: "cancelled", cancelledBy: "host", cancelReason: "Out sick" });
  const cancelledEvent = await database.query<{ status: string }>('SELECT status FROM "CalendarEvent" WHERE id=$1', [
    cancelled.calendarEventId,
  ]);
  expect(cancelledEvent.rows[0].status).toBe("cancelled");

  await openItemMenu(page, mona.locator("[data-item-actions-trigger]"));
  await page.locator("[data-booking-host-reschedule]").click();
  const reschedule = page.locator("[data-booking-host-reschedule-dialog]");
  await expect(reschedule).toContainText(hostActions.rescheduleTitle.replace("{name}", "Mona Move"));
  await pickLaterDay(reschedule.locator("[data-booking-calendar]"));
  await reschedule.locator("[data-booking-slots] button").last().click();
  const moving = refreshes.afterAction(
    serverActionIds(
      "app/[locale]/(protected)/w/[workspace]/calendar/booking-actions.ts",
      "rescheduleHostedBookingAction",
    ),
  );
  await reschedule.locator("#booking-host-reschedule-save").click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: hostActions.rescheduled.replace("{name}", "Mona Move") }),
  ).toBeVisible();
  await expect(reschedule).toHaveCount(0);
  const moved = await bookingFor(database, monaEmail);
  expect(moved.status).toBe("confirmed");
  expect(moved.rescheduledAt).not.toBeNull();
  expect(moved.startsAt.getTime()).not.toBe(monaBooked.startsAt.getTime());
  const movedEvent = await database.query<{ startsAt: Date }>('SELECT "startsAt" FROM "CalendarEvent" WHERE id=$1', [
    moved.calendarEventId,
  ]);
  expect(movedEvent.rows[0].startsAt.getTime()).toBe(moved.startsAt.getTime());
  await expect(upcoming).toHaveCount(1);
  await moving.settled();

  await page.goto(caraManage);
  await expect(page.locator('[data-booking-manage="cancelled"] [data-booking-cancelled-by="host"]')).toContainText(
    "cancelled this booking. Reason: Out sick",
  );
  await expect(page.locator("[data-booking-cancel]")).toHaveCount(0);

  await page.goto(monaManage);
  await expect(when).toBeVisible();
  await expect(when).not.toHaveText(whenBooked);
  await expect(page.locator("[data-booking-cancel]")).toBeVisible();

  const kinds = (address: string) => sentEmailsTo(address).map((email) => email.subject.split(":")[0]);
  await expect.poll(() => kinds(caraEmail)).toEqual(["Confirmed", "Cancelled"]);
  await expect.poll(() => kinds(monaEmail)).toEqual(["Confirmed", "Rescheduled"]);
  const [caraConfirmed, caraCancelled] = sentEmailsTo(caraEmail);
  expect(caraConfirmed.from).toBe('"Browser workspace via Customermates" <mail@customermates.test>');
  expect(emailLanguage(caraConfirmed)).toBe("en");
  expect(emailLinks(caraConfirmed)).toContain(caraManage);
  expect(emailText(caraCancelled)).toContain("Out sick");
  expect(emailLinks(caraCancelled)).not.toContain(caraManage);
  const monaMoved = sentEmailsTo(monaEmail)[1];
  expect(emailText(monaMoved)).toContain(englishMessages.BookingEmail.labelPrevious);
  expect(emailLinks(monaMoved)).toContain(monaManage);
  expect(errors).toEqual([]);
});

const uint32 = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];

function crc32(bytes: number[]) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: number[]) {
  const body = [...Buffer.from(type, "latin1"), ...data];
  return [...uint32(data.length), ...body, ...uint32(crc32(body))];
}

// A square PNG of one colour, small enough to read in a failure report and real enough for a browser to decode.
function solidPng(size: number, rgb: [number, number, number]) {
  const row = [0, ...Array.from({ length: size }, () => rgb).flat()];
  const pixels = Array.from({ length: size }, () => row).flat();
  return Buffer.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...pngChunk("IHDR", [...uint32(size), ...uint32(size), 8, 2, 0, 0, 0]),
    ...pngChunk("IDAT", [...deflateSync(Buffer.from(pixels))]),
    ...pngChunk("IEND", []),
  ]);
}

test("a logo and an accent colour set under Branding show on the workspace's booking page", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await asOwnVisitor(page);
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId, { title: "Branded call" });
  const brandOf = async () =>
    (
      await database.query<{ accentColor: string | null; logoType: string | null; logoKey: string | null }>(
        'SELECT "accentColor","logoType","logoKey" FROM "CompanyBrand" WHERE "companyId"=$1',
        [workspace.companyId],
      )
    ).rows[0];

  await page.goto(appPath(workspace.slug, "/settings/general"));
  const branding = page.locator("#settings-general-branding");
  await expect(branding).toContainText("Branding");
  await expect(branding.locator("#settings-general-branding-logo-preview")).toContainText("No logo");
  await expectHydrated(branding.locator("#settings-general-branding-logo-upload"));

  await branding
    .locator("#settings-general-branding-logo-input")
    .setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg></svg>") });
  await expect(branding.locator("#settings-general-branding-logo-error")).toHaveText(
    "Choose a PNG, JPEG or WebP image.",
  );
  expect(await brandOf()).toBeUndefined();

  await branding
    .locator("#settings-general-branding-logo-input")
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: solidPng(24, [15, 98, 254]) });
  const settingsLogo = branding.locator("#settings-general-branding-logo-preview img[data-brand-logo]");
  await expect(settingsLogo).toBeVisible();
  const navLogo = page.locator("#nav-workspace-menu img[data-workspace-logo]");
  if (test.info().project.use.isMobile) {
    await expect(page.locator("#sidebar-trigger")).toHaveAttribute("aria-disabled", "false");
    await page.locator("#sidebar-trigger").click();
    await expect(navLogo).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navLogo).toBeHidden();
  } else {
    await expect(navLogo).toBeVisible();
  }
  await expect(branding.locator("#settings-general-branding-logo-error")).toHaveCount(0);

  const unsavedChanges = page.locator("[data-slot='unsaved-changes-bar']");
  await branding.locator("#settings-general-branding-accent").fill("#0F62FE");
  await expect(branding.locator("#settings-general-branding-accent-reset")).toBeVisible();
  await page.locator("#settings-general-save").click();
  await expect(unsavedChanges).toHaveCount(0);
  await expect(branding.locator("#settings-general-branding-accent")).toHaveValue("#0f62fe");
  const stored = await brandOf();
  expect(stored).toMatchObject({ accentColor: "#0f62fe", logoType: "image/png" });

  await page.goto(publicPath(`/book/${link.token}`));
  await expect(page.locator("#public-booking-title")).toHaveText("Branded call");
  await expect(page.locator("#public-booking")).toHaveAttribute("data-brand-accent", "#0f62fe");
  const logo = page.locator('#public-booking aside img[data-booking-image="logo"]');
  await expect(logo).toHaveAttribute("src", `/api/brand/logo/${stored.logoKey}`);
  await expect(logo).toHaveAttribute("alt", "Browser workspace");
  await expect
    .poll(() => logo.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)))
    .toBe(24);
  const served = await page.request.get(`/api/brand/logo/${stored.logoKey}`);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  expect(served.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await page.request.get("/api/brand/logo/unknown_key_abcdefghijklmnopqrstu")).status()).toBe(404);

  await clickHydrated(page.locator("[data-booking-slots] button").first());
  const confirm = page.getByRole("button", { name: "Confirm booking", exact: true });
  await expect(confirm).toHaveCSS("background-color", "rgb(15, 98, 254)");
  await expect(confirm).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.locator("#booking-name").fill("Bea Brand");
  await page.locator("#booking-email").fill("bea.brand@synthetic.test");
  await confirmLikeAPerson(page);

  const confirmed = page.locator("[data-booking-confirmed]");
  await expect(confirmed).toContainText("You are booked");
  await expect(confirmed.locator('img[data-booking-image="logo"]')).toBeVisible();
  await confirmed.locator("[data-booking-manage-link]").click();
  await expect(page.locator('[data-booking-manage="upcoming"] img[data-booking-image="logo"]')).toBeVisible();
  await expect(page.locator("#public-booking")).toHaveAttribute("data-brand-accent", "#0f62fe");
  await expect(page.locator("[data-booking-reschedule]")).toHaveCSS("background-color", "rgb(15, 98, 254)");

  await page.goto(appPath(workspace.slug, "/settings/general"));
  await clickHydrated(branding.locator("#settings-general-branding-logo-remove"));
  await expect(branding.locator("#settings-general-branding-logo-preview")).toContainText("No logo");
  await expect(page.locator("#nav-workspace-menu img[data-workspace-logo]")).toHaveCount(0);
  await branding.locator("#settings-general-branding-accent-reset").click();
  await expect(branding.locator("#settings-general-branding-accent")).toHaveValue("");
  await page.locator("#settings-general-save").click();
  await expect(unsavedChanges).toHaveCount(0);
  expect(await brandOf()).toMatchObject({ accentColor: null, logoType: null, logoKey: null });

  await page.goto(publicPath(`/book/${link.token}`));
  await expect(page.locator("#public-booking-title")).toHaveText("Branded call");
  await expect(page.locator("#public-booking img[data-booking-image]")).toHaveCount(0);
  await expect(page.locator('#public-booking aside [data-booking-image="initials"]')).toBeVisible();
  expect(await page.locator("#public-booking").getAttribute("data-brand-accent")).toBeNull();
  expect(errors).toEqual([]);
});

test("a round robin page books the free host with the fewest upcoming bookings", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await asOwnVisitor(page);
  const ownerCalendar = await connectCalendar(database, workspace, "owner@synthetic.test");
  const colleagueId = await addAdministrator(database, workspace.companyId, `clara-${randomUUID()}@synthetic.test`);
  const colleagueCalendar = await connectCalendar(
    database,
    { companyId: workspace.companyId, userId: colleagueId },
    "clara@synthetic.test",
  );
  const link = await addBookingPage(database, workspace, ownerCalendar, {
    title: "Team demo",
    assignment: "roundRobin",
  });
  await database.query(
    'INSERT INTO "BookingLinkHost"("bookingLinkId","companyId","userId","calendarId",position) VALUES($1,$2,$3,$4,0)',
    [link.id, workspace.companyId, colleagueId, colleagueCalendar],
  );
  await addBooking(database, workspace, link.id, {
    startsAt: new Date(Date.now() + 20 * 86_400_000),
    inviteeName: "Earlier Guest",
    inviteeEmail: "earlier@synthetic.test",
  });

  await page.goto(publicPath(`/book/${link.token}`));
  await expect(page.locator("#public-booking-title")).toHaveText("Team demo");
  await clickHydrated(page.locator("[data-booking-slots] button").first());
  await page.locator("#booking-name").fill("Rob Round");
  await page.locator("#booking-email").fill("rob.round@synthetic.test");
  await confirmLikeAPerson(page);

  await expect(page.locator("[data-booking-confirmed]")).toContainText("With Clara Admin");
  const booked = await bookingOf(database, link.id);
  expect(booked).toMatchObject({ status: "confirmed", hostUserId: colleagueId });
  expect(errors).toEqual([]);
});

// Opens the app's date picker and walks its months to the given YYYY-MM-DD day.
async function pickDate(page: Page, trigger: Locator, iso: string) {
  await trigger.click();
  const popover = page.locator('[data-slot="popover-content"]').filter({ has: page.locator("button[data-day]") });
  const day = popover.locator(`button[data-day="${iso}"]`);
  for (let step = 0; step < 60 && !(await day.isVisible()); step += 1)
    await popover.locator("button.rdp-button_next").click();
  await day.click();
  await expect(popover).toHaveCount(0);
}

async function slotStarts(page: Page) {
  await expect(page.locator("[data-booking-slots] button").first()).toBeVisible();
  return page
    .locator("[data-booking-slots] button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("data-slot-start") ?? ""));
}

async function addCalendarEvent(
  database: Client,
  owner: { companyId: string },
  calendar: { accountId: string; calendarId: string },
  event: { startsAt: Date; endsAt: Date; allDay?: boolean; transparency?: string },
) {
  await database.query(
    'INSERT INTO "CalendarEvent"(id,"companyId","connectedAccountId","calendarId","unipileEventId",title,"startsAt","endsAt","allDay",transparency,"updatedAt") VALUES($1,$2,$3,$4,$5,\'Busy\',$6,$7,$8,$9,now())',
    [
      randomUUID(),
      owner.companyId,
      calendar.accountId,
      calendar.calendarId,
      `e2e_event_${randomUUID()}`,
      event.startsAt,
      event.endsAt,
      event.allDay ?? false,
      event.transparency ?? "opaque",
    ],
  );
}

test("a visitor shows the times in another time zone and books in it", async ({
  page,
  database,
  workspace,
  isMobile,
}) => {
  const errors = collectPageErrors(page);
  await asOwnVisitor(page);
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId, { title: "Zone call" });

  await page.goto(publicPath(`/book/${link.token}`));
  const [firstStart] = await slotStarts(page);
  const picker = page.locator("[data-booking-time-zone]");
  const search = page.getByPlaceholder(englishMessages.PublicBooking.timeZoneSearch);
  await walkPopover(page, picker, async () => {
    if (isMobile) await expect(search).not.toBeFocused();
    else await expect(search).toBeFocused();
  });
  await clickHydrated(picker);
  await search.fill("Kolkata");
  await expect(page.locator("[data-time-zone]")).toHaveCount(1);
  await page.locator('[data-time-zone="Asia/Kolkata"]').click();
  await expect(picker).toHaveAttribute("data-booking-time-zone", "Asia/Kolkata");

  const shown = page.locator(`[data-booking-slots] button[data-slot-start="${firstStart}"]`);
  const expected = await page.evaluate(
    (iso) =>
      new Intl.DateTimeFormat(document.documentElement.lang || "en", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }).format(new Date(iso)),
    firstStart,
  );
  await expect(shown).toHaveText(expected);
  await shown.click();
  await page.locator("#booking-name").fill("Zara Zone");
  await page.locator("#booking-email").fill("zara.zone@synthetic.test");
  await confirmLikeAPerson(page);

  await expect(page.locator("[data-booking-confirmed]")).toContainText("Asia/Kolkata");
  const stored = await database.query<{ timeZone: string; startsAt: Date }>(
    'SELECT "timeZone","startsAt" FROM "Booking" WHERE "bookingLinkId"=$1',
    [link.id],
  );
  expect(stored.rows[0].timeZone).toBe("Asia/Kolkata");
  expect(stored.rows[0].startsAt.toISOString()).toBe(firstStart);
  expect(errors).toEqual([]);
});

test("two visitors pick the same time and only the first one gets it", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const calendarId = await connectCalendar(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendarId, { title: "Popular call" });
  const second = await page.context().newPage();
  await asOwnVisitor(page);
  await asOwnVisitor(second);

  for (const [visitor, name] of [
    [page, "First Visitor"],
    [second, "Second Visitor"],
  ] as const) {
    await visitor.goto(publicPath(`/book/${link.token}`));
    await clickHydrated(visitor.locator("[data-booking-slots] button").first());
    await visitor.locator("#booking-name").fill(name);
    await visitor.locator("#booking-email").fill(`${name.split(" ")[0].toLowerCase()}@synthetic.test`);
  }
  const taken = await page.locator("aside [data-booking-when]").innerText();
  expect(await second.locator("aside [data-booking-when]").innerText()).toBe(taken);

  await confirmLikeAPerson(page);
  await expect(page.locator("[data-booking-confirmed]")).toContainText("You are booked");
  await confirmLikeAPerson(second);

  await expect(second.locator('#public-booking [role="alert"]')).toContainText(
    englishMessages.PublicBooking.problem.slotTaken,
  );
  await expect(second.locator("[data-booking-confirmed]")).toHaveCount(0);
  const bookings = await database.query<{ inviteeName: string }>(
    'SELECT "inviteeName" FROM "Booking" WHERE "bookingLinkId"=$1 AND status=\'confirmed\'',
    [link.id],
  );
  expect(bookings.rows.map((row) => row.inviteeName)).toEqual(["First Visitor"]);
  await second.close();
  expect(errors).toEqual([]);
});

test("an entry in the host's calendar closes its time, also one the sync has not seen yet", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await asOwnVisitor(page);
  const calendar = await connectCalendarAccount(database, workspace, "owner@synthetic.test");
  const link = await addBookingPage(database, workspace, calendar.calendarId, { title: "Busy call" });

  await page.goto(publicPath(`/book/${link.token}`));
  const [synced, unsynced, later] = await slotStarts(page);
  const half = 30 * 60_000;

  await addCalendarEvent(database, workspace, calendar, {
    startsAt: new Date(synced),
    endsAt: new Date(Date.parse(synced) + half),
  });
  seedLocalCalendarEvent(
    localE2eEnvironment().providerDirectory,
    `e2e_local_${calendar.accountId}`,
    `e2e_local_${calendar.calendarId}`,
    {
      object: "CalendarEvent",
      id: `e2e_event_${randomUUID()}`,
      title: "Made in Google a moment ago",
      is_cancelled: false,
      start: { type: "datetime", date_time: unsynced },
      end: { type: "datetime", date_time: new Date(Date.parse(unsynced) + half).toISOString() },
      transparency: "opaque",
    },
  );

  await page.reload();
  const shown = await slotStarts(page);
  expect(shown).not.toContain(synced);
  expect(shown).toContain(unsynced);

  await page.locator(`[data-booking-slots] button[data-slot-start="${unsynced}"]`).click();
  await page.locator("#booking-name").fill("Late Larry");
  await page.locator("#booking-email").fill("late.larry@synthetic.test");
  await confirmLikeAPerson(page);
  await expect(page.locator('#public-booking [role="alert"]')).toContainText(
    englishMessages.PublicBooking.problem.slotTaken,
  );
  expect(await bookingOf(database, link.id)).toBeUndefined();

  await clickHydrated(page.locator(`[data-booking-slots] button[data-slot-start="${later}"]`));
  await page.locator("#booking-name").fill("Late Larry");
  await page.locator("#booking-email").fill("late.larry@synthetic.test");
  await confirmLikeAPerson(page);
  await expect(page.locator("[data-booking-confirmed]")).toContainText("You are booked");
  expect(errors).toEqual([]);
});

test("a page's appearance and availability set in the editor show on the public page", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const calendar = await connectCalendarAccount(database, workspace, "owner@synthetic.test");
  const weekNumbers = await addCalendar(database, workspace, calendar.accountId, "Kalenderwochen");
  const link = await addBookingPage(database, workspace, calendar.calendarId, { title: "Settings call" });

  const visitor = await page.context().newPage();
  await asOwnVisitor(visitor);
  await visitor.goto(publicPath(`/book/${link.token}`));
  const [firstStart] = await slotStarts(visitor);
  const firstDay = firstStart.slice(0, 10);
  const nextDay = new Date(Date.parse(`${firstDay}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  // An all-day week number in the subscribed calendar shuts the first free day while that calendar is checked.
  await addCalendarEvent(
    database,
    workspace,
    { accountId: calendar.accountId, calendarId: weekNumbers },
    {
      startsAt: new Date(`${firstDay}T00:00:00.000Z`),
      endsAt: new Date(`${nextDay}T00:00:00.000Z`),
      allDay: true,
    },
  );
  await visitor.reload();
  expect((await slotStarts(visitor)).some((start) => start.startsWith(firstDay))).toBe(false);

  await page.goto(appPath(workspace.slug, "/calendar?panel=booking"));
  const panel = page.locator("[data-booking-panel]");
  const row = panel.locator("[data-booking-link]").filter({ hasText: "Settings call" });
  await expect(row).toBeVisible();
  await openItemMenu(page, row.locator("[data-item-actions-trigger]"));
  await page.locator("[data-booking-edit]").click();
  const dialog = page.getByRole("dialog").filter({ hasNot: page.locator("[data-booking-panel]") });
  await dialog.locator("#nameShown").click();
  await page.getByRole("option", { name: englishMessages.Booking.appearance.name.custom, exact: true }).click();
  await dialog.locator("#customName").fill("Acme Studio");
  await dialog.locator("#booking-show-duration").click();
  await expect(dialog.locator("[data-booking-preview-pane] [data-booking-name]")).toHaveText("Acme Studio");
  await pickDate(page, dialog.locator("#booking-blocked-date"), nextDay);
  const until = new Date(Date.parse(`${firstDay}T00:00:00.000Z`) + 40 * 86_400_000).toISOString().slice(0, 10);
  await pickDate(page, dialog.locator("#booking-bookable-until"), until);
  await expect(dialog.locator("#booking-bookable-until")).not.toContainText("/");
  await expect(dialog.locator("#booking-bookable-until")).toContainText(until.slice(0, 4));
  await expect(dialog.locator(`[data-blocked-date="${nextDay}"]`)).toBeVisible();
  const weekNumbersBox = dialog.locator(`[data-conflict-calendar="${weekNumbers}"]`);
  await expect(weekNumbersBox).toBeChecked();
  await weekNumbersBox.click();
  await expect(weekNumbersBox).not.toBeChecked();
  await dialog.locator("#booking-link-modal-save").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(englishMessages.Booking.saved);

  const stored = await database.query<{
    nameShown: string;
    customName: string;
    showDuration: boolean;
    blockedDates: string[];
    excludedCalendarIds: string[];
    bookableUntil: string;
  }>(
    'SELECT "nameShown","customName","showDuration","blockedDates","excludedCalendarIds","bookableUntil" FROM "BookingLink" WHERE id=$1',
    [link.id],
  );
  expect(stored.rows[0]).toEqual({
    nameShown: "custom",
    customName: "Acme Studio",
    showDuration: false,
    blockedDates: [nextDay],
    excludedCalendarIds: [weekNumbers],
    bookableUntil: until,
  });

  await visitor.reload();
  await expect(visitor.locator("aside [data-booking-name]")).toHaveText("Acme Studio");
  await expect(visitor.locator("aside [data-booking-duration]")).toHaveCount(0);
  const offered = await slotStarts(visitor);
  expect(offered.some((start) => start.startsWith(firstDay))).toBe(true);
  expect(offered.some((start) => start.startsWith(nextDay))).toBe(false);
  await visitor.close();
  expect(errors).toEqual([]);
});
