import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };

import { findSolution } from "../../core/solutions/solution-catalog";
import { appPath } from "./app-paths";
import { DEMO_COMPANY_ID, DEMO_MEMBERS, DEMO_SLUG, expect, test } from "./demo-seed";
import { desktopOnly } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";

const DASHBOARD = appPath(DEMO_SLUG, "/dashboard");

const SALES_DASHBOARD = appPath(findSolution("sales-pipeline").workspaceSlugs.en, "/dashboard");

/** Requests the page sends to another origin. Seeded avatar photos point at the public website. */
function externalRequests(page: Page) {
  const origin = localE2eEnvironment().baseUrl;
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin && !url.pathname.startsWith("/demo/avatars/"))
      requests.push(url.href);
  });
  return requests;
}

test("the map widget draws its basemap and pins from the app's own origin", async ({ page, errors }) => {
  const external = externalRequests(page);
  const basemap: number[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/maps/v1/world.json") basemap.push(response.status());
  });
  await page.goto(DASHBOARD);
  const card = page.locator('[data-widget-kind="map"]');
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => basemap, { message: "the world basemap loads from public/maps" }).toEqual([200]);
  const markers = card.locator("[data-map-marker]");
  await expect(markers.first()).toBeVisible();
  await expect(card.locator("[data-map-legend]").first()).toBeVisible();
  // The seeded customers span several segments, so the legend explains the neutral ring of clusters without a majority.
  await expect(card.locator('[data-map-legend="mixed"]')).toHaveText("Mixed");
  await card.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(markers.first()).toBeVisible();
  const viewport = card.locator("[data-map-viewport]");
  const pin = card.locator('[data-map-marker="pin"]').first();
  for (let step = 0; step < 8 && (await pin.count()) === 0; step += 1) {
    const zoom = await viewport.getAttribute("data-zoom");
    await card.locator('[data-map-marker="cluster"]').first().click();
    await expect
      .poll(async () => (await pin.count()) > 0 || (await viewport.getAttribute("data-zoom")) !== zoom)
      .toBe(true);
  }
  const frame = await viewport.boundingBox();
  let target = pin;
  for (const candidate of await card.locator('[data-map-marker="pin"]').all()) {
    const box = await candidate.boundingBox();
    const inside =
      frame &&
      box &&
      box.x >= frame.x + 48 &&
      box.y >= frame.y + 8 &&
      box.x + box.width <= frame.x + frame.width - 8 &&
      box.y + box.height <= frame.y + frame.height - 24;
    if (inside) {
      target = candidate;
      break;
    }
  }
  await target.click();
  const details = page.locator("[data-map-widget-popover]");
  await expect(details).toBeVisible();
  // A plain click opens the record drawer over the dashboard; the link keeps the record page for a new tab.
  await expect(details.getByRole("link", { name: "Open record", exact: true })).toHaveAttribute(
    "href",
    /\/records\/[^/]+\/[^/]+$/,
  );
  await details.getByRole("link", { name: "Open record", exact: true }).click();
  await expect(page.getByRole("dialog").last()).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("the calendar widgets list upcoming records and open a day of the month overview in the records drawer", async ({
  page,
  errors,
}) => {
  await page.goto(DASHBOARD);
  const upcoming = page.locator('[data-calendar-layout="upcoming"]');
  await upcoming.scrollIntoViewIfNeeded();
  await expect(upcoming.locator("[data-calendar-item]").first()).toBeVisible();
  await page.goto(SALES_DASHBOARD);
  const month = page.locator('[data-calendar-layout="month"]');
  await month.scrollIntoViewIfNeeded();
  const busyDay = month.locator('[data-calendar-day]:not([data-heat="0"])').first();
  await expect(busyDay).toBeVisible();
  const label = (await busyDay.getAttribute("aria-label")) ?? "";
  const [, day, count] = /^(.+): (\d+) records?/u.exec(label) ?? [];
  await busyDay.click();
  // A day opens the right-hand records drawer, as a chart segment does, listing exactly that day's records.
  const drawer = page.getByRole("dialog", { name: day, exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("heading", { name: day, exact: true })).toBeVisible();
  await expect(drawer.locator("[data-linked-records-summary]")).toHaveText(
    `Closing this month · ${count} contributing record${count === "1" ? "" : "s"}`,
  );
  await expect(drawer.locator("[data-linked-records-table] [data-row-id]")).toHaveCount(Math.min(Number(count), 25));
  const preview = drawer.locator('[data-widget-detail-chart] [data-calendar-layout="month"]');
  await expect(preview).toBeVisible();
  await expect(preview.locator(`[data-calendar-day]:not([data-heat="0"])`).first()).toBeVisible();
  // Another busy day in the drawer's preview switches the drawer to that day's records, and back.
  const busyKey = await busyDay.getAttribute("data-calendar-day");
  const otherDay = preview
    .locator(`[data-calendar-day]:not([data-heat="0"]):not([data-calendar-day="${busyKey}"])`)
    .first();
  // In the last days of a month, such as 30 and 31 December 2026, the seeded deals leave one busy day in it: the other
  // one is a month later.
  const inNextMonth = (await otherDay.count()) === 0;
  if (inNextMonth) await preview.getByRole("button", { name: "Next month" }).click();
  await expect(otherDay).toBeVisible();
  const [, otherName, otherCount] =
    /^(.+): (\d+) records?/u.exec((await otherDay.getAttribute("aria-label")) ?? "") ?? [];
  await otherDay.click();
  const otherDrawer = page.getByRole("dialog", { name: otherName, exact: true });
  await expect(otherDrawer.getByRole("heading", { name: otherName, exact: true })).toBeVisible();
  await expect(otherDrawer.locator("[data-linked-records-summary]")).toHaveText(
    `Closing this month · ${otherCount} contributing record${otherCount === "1" ? "" : "s"}`,
  );
  await expect(otherDrawer.locator("[data-linked-records-table] [data-row-id]")).toHaveCount(
    Math.min(Number(otherCount), 25),
  );
  if (inNextMonth) await otherDrawer.getByRole("button", { name: "Previous month" }).click();
  await otherDrawer.locator(`[data-widget-detail-chart] [data-calendar-day="${busyKey}"]`).click();
  await expect(drawer.getByRole("heading", { name: day, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(busyDay).toBeFocused();
  // The day cells stay keyboard operable: arrow keys move between days and Enter opens the drawer.
  await page.keyboard.press("ArrowRight");
  const next = month.locator("[data-calendar-day]:focus");
  await expect(next).toHaveCount(1);
  const nextDay = /^(.+): /u.exec((await next.getAttribute("aria-label")) ?? "")?.[1];
  const nextCell = month.locator(`[data-calendar-day="${await next.getAttribute("data-calendar-day")}"]`);
  await page.keyboard.press("Enter");
  const nextDrawer = page.getByRole("dialog", { name: nextDay, exact: true });
  await expect(nextDrawer).toBeVisible();
  // Keyboard focus shows the close button's tooltip, which takes the first Escape.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(nextDrawer).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(nextCell).toBeFocused();
  const shown = await month.getAttribute("data-calendar-month");
  await month.getByRole("button", { name: "Next month" }).click();
  await expect(month).not.toHaveAttribute("data-calendar-month", shown ?? "");
  await month.getByRole("button", { name: "Previous month" }).click();
  await expect(month).toHaveAttribute("data-calendar-month", shown ?? "");
  expect(errors).toEqual([]);
});

test("the widget builder creates a map widget and an upcoming calendar widget", async ({
  page,
  database,
  errors,
}) => {
  desktopOnly("The builder's phone layout is covered by the widget control specs");
  test.setTimeout(180000);
  const names = [`Map from the builder ${Date.now()}`, `Upcoming from the builder ${Date.now()}`];
  try {
    await page.goto(DASHBOARD);
    for (const [starter, name] of [
      ["#widget-kind-map", names[0]],
      ["#widget-kind-calendar-upcoming", names[1]],
    ] as const) {
      await page.locator("#dashboard-add-widget").click();
      await page.getByRole("dialog").locator(starter).click();
      const dialog = page.getByRole("dialog", { name: "Add widget", exact: true });
      const nameInput = dialog.locator("#name");
      await expect(nameInput).toHaveValue("");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(nameInput).toHaveAttribute("aria-invalid", "true");
      await expect(dialog.locator("#name-error")).toHaveText(englishMessages.Common.errors.mustNotBeBlank);
      await page.mouse.move(0, 0);
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      await nameInput.fill(name);
      const preview = dialog.locator('[data-slot="widget-preview"]');
      await expect(
        preview.locator(starter === "#widget-kind-map" ? "[data-map-marker]" : "[data-calendar-layout]").first(),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      const card = page.locator(`[data-widget-kind="${starter === "#widget-kind-map" ? "map" : "calendar"}"]`, {
        has: page.getByRole("heading", { name, exact: true }),
      });
      await expect(async () => {
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeVisible();
      }).toPass({ timeout: 15000 });
    }
    const { rows } = await database.query<{ kind: string; timeZone: string | null }>(
      `SELECT kind::text AS kind, "calendarQuery"->>'timeZone' AS "timeZone" FROM "Widget"
       WHERE "companyId"=$1 AND "userId"=$2 AND name = ANY($3) AND "deletedAt" IS NULL ORDER BY kind`,
      [DEMO_COMPANY_ID, DEMO_MEMBERS.maxBergmann.userId, names],
    );
    expect(rows.map((row) => row.kind)).toEqual(["calendar", "map"]);
    expect(rows[0].timeZone).toBeTruthy();
    expect(errors).toEqual([]);
  } finally {
    await database.query(`DELETE FROM "Widget" WHERE "companyId"=$1 AND name = ANY($2)`, [DEMO_COMPANY_ID, names]);
  }
});
