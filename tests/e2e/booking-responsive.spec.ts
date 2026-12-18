import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import type { Client } from "pg";

import { APP_LOCALES, DEFAULT_LOCALE } from "../../i18n/locale-registry";
import { publicPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { anonymous } from "./view-sharing-helpers";
import { e2eAppMode } from "./workspace-switching";

test.skip(
  e2eAppMode() === "self-hosted",
  "Booking pages use the hosted calendar connection and exist on Customermates Cloud only",
);

const WORKING_DAY = [{ start: "09:00", end: "17:00" }];
const WEEKDAYS = Object.fromEntries(
  ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, WORKING_DAY]),
);

/** English and German: the owner checks the page in both. */
const GERMAN = APP_LOCALES.find((locale) => locale === "de") ?? DEFAULT_LOCALE;
const LOCALES = [DEFAULT_LOCALE, GERMAN];

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1280, height: 600 },
];

async function bookingPage(database: Client, owner: { companyId: string; userId: string }) {
  const accountId = randomUUID();
  const calendarId = randomUUID();
  const id = randomUUID();
  const token = `e2e${randomUUID().replace(/-/gu, "")}`;
  await database.query(
    'INSERT INTO "ConnectedAccount"(id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","hasCalendar","emailAddress","displayName","updatedAt") VALUES($1,$2,$3,$4,\'google\',\'ok\',true,true,\'owner@synthetic.test\',\'Owner\',now())',
    [accountId, owner.companyId, owner.userId, `e2e_local_${accountId}`],
  );
  await database.query(
    'INSERT INTO "Calendar"(id,"companyId","connectedAccountId","unipileCalendarId",name,"updatedAt") VALUES($1,$2,$3,$4,\'Work\',now())',
    [calendarId, owner.companyId, accountId, `e2e_local_${calendarId}`],
  );
  await database.query(
    'INSERT INTO "BookingLink"(id,"companyId","userId","calendarId",token,title,description,"durationMinutes","minNoticeMinutes","horizonDays","timeZone","workingHours","withVideo","updatedAt") VALUES($1,$2,$3,$4,$5,\'Intro call: 30 minutes with the team\',\'Thirty minutes by video: questions about the product, the setup or your use case.\',30,0,60,\'UTC\',$6,true,now())',
    [id, owner.companyId, owner.userId, calendarId, token, JSON.stringify(WEEKDAYS)],
  );
  return token;
}

/** The page never scrolls sideways and nothing on it pokes out of the window. */
async function expectNoSidewaysOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>("#public-booking *")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > width + 1 || box.left < -1);
      })
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`.slice(0, 120));
    return { scroll: document.documentElement.scrollWidth - width, wide };
  });
  expect(overflow.scroll).toBeLessThanOrEqual(0);
  expect(overflow.wide).toEqual([]);
}

/** The card shows all of its content: nothing inside it is cut off, and its last time can be scrolled to. */
async function expectCardWhole(page: Page) {
  const card = page.locator("[data-booking-card]");
  const clipped = await card.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(clipped).toBeLessThanOrEqual(1);
  const last = page.locator("[data-booking-slots] button").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  const box = await card.boundingBox();
  const scrolledTop = await page.evaluate(() => {
    const scroller = document.querySelector("#public-booking")?.closest(".overflow-y-auto");
    scroller?.scrollTo({ top: 0 });
    return scroller ? scroller.scrollTop : 0;
  });
  expect(scrolledTop).toBe(0);
  expect((await card.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);
}

async function columns(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const slots = document.querySelector<HTMLElement>("[data-booking-slots]");
    return {
      aside: box("[data-booking-card] aside"),
      calendar: box("[data-booking-calendar]"),
      times: box("[data-booking-slots]"),
      card: box("[data-booking-card]"),
      slotColumns: slots ? getComputedStyle(slots).gridTemplateColumns.split(" ").length : 0,
    };
  });
}

test.describe("booking page layout", () => {
  for (const viewport of VIEWPORTS) {
    test(`fits ${viewport.width}×${viewport.height} without clipping or sideways scrolling`, async ({
      browser,
      database,
      workspace,
    }, testInfo) => {
      const visitor = await anonymous(browser, testInfo);
      const page = visitor.page;
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.9.${viewport.width % 250}.${viewport.height % 250}` });
      const token = await bookingPage(database, workspace);
      await page.setViewportSize(viewport);

      for (const locale of LOCALES) {
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
          await page.goto(publicPath(`/book/${token}`, locale));
          await expect(page.locator("html")).toHaveAttribute("lang", new RegExp(`^${locale}`, "u"));
          await expect(page.locator("[data-booking-slots] button").first()).toBeVisible();
          await expectNoSidewaysOverflow(page);
          await expectCardWhole(page);

          const layout = await columns(page);
          if (viewport.width < 700) {
            expect(layout.slotColumns).toBe(3);
            expect(layout.times!.top).toBeGreaterThan(layout.calendar!.bottom - 1);
            expect(layout.calendar!.width).toBeGreaterThan(layout.card!.width - 60);
          } else if (viewport.width < 1000) {
            expect(layout.slotColumns).toBe(1);
            expect(layout.times!.left).toBeGreaterThan(layout.calendar!.right - 1);
            expect(layout.calendar!.top).toBeGreaterThan(layout.aside!.bottom - 1);
          } else {
            expect(layout.slotColumns).toBe(1);
            expect(layout.calendar!.left).toBeGreaterThan(layout.aside!.right - 1);
            expect(layout.times!.left).toBeGreaterThan(layout.calendar!.right - 1);
          }

          await page.evaluate(() =>
            document.querySelector("#public-booking")?.closest(".overflow-y-auto")?.scrollTo(0, 0),
          );
          const name = `booking-${viewport.width}x${viewport.height}-${locale}-${colorScheme}.png`;
          const path = testInfo.outputPath(name);
          await page.screenshot({ path, fullPage: false });
          await testInfo.attach(name, { path, contentType: "image/png" });
        }
      }
      await visitor.close();
    });
  }

  test("brings the times of a tapped day into view on a phone and keeps keyboard focus visible", async ({
    page,
    database,
    workspace,
  }) => {
    const errors = collectPageErrors(page);
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "10.9.7.7" });
    const token = await bookingPage(database, workspace);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto(publicPath(`/book/${token}`));
    const calendar = page.locator("[data-booking-calendar]");
    await expect(page.locator("[data-booking-slots] button").first()).toBeVisible();

    const day = calendar.locator('button[data-day]:not([disabled]):not([data-selected-single="true"])').first();
    await day.click();
    await expect(page.locator("[data-booking-day-heading]")).toBeInViewport();

    for (const button of await page.locator("[data-booking-slots] button").all())
      expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

    await page.locator("[data-booking-slots] button").first().focus();
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return "none";
      const style = getComputedStyle(active);
      return `${style.boxShadow} ${style.outlineStyle}`;
    });
    expect(ring).not.toBe("none none");
    expect(errors).toEqual([]);
  });
});
