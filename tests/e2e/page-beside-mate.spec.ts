import type { Locator, Page } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { cloudOnly, collectPageErrors, desktopOnly, expect, phoneOnly, test } from "./fixtures";
import { openItemContextMenu } from "./item-actions";
import { recordItem, recordWindow } from "./record-rows";

type WatchedPage = typeof globalThis & { pageWidths: Set<number> };

const WIDE = { width: 1440, height: 900 };
const LESS_WIDE = { width: 1439, height: 900 };

const mate = (page: Page) => page.getByTestId("agent-panel");
const main = (page: Page) => page.locator("main");

async function box(locator: Locator) {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { left: x, top: y, right: x + width, bottom: y + height, width };
}

/** The controls that the page or its overlay shows inside its own edges and that lie under Mate's panel. */
async function coveredControls(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(":is(main, [data-overlay-surface]) :is(a[href], button, input)")]
      .filter((control) => {
        if (control.closest("[data-agent-surface]")) return false;
        const { left, top, width, height } = control.getBoundingClientRect();
        const middle = left + width / 2;
        const surface = control.closest("[data-overlay-surface], main")!.getBoundingClientRect();
        if (width === 0 || height === 0 || middle < surface.left || middle > surface.right) return false;
        return document.elementFromPoint(middle, top + height / 2)?.closest("[data-agent-surface]");
      })
      .map((control) => control.getAttribute("aria-label") ?? control.textContent),
  );
}

async function addService(page: Page, companyId: string, name: string) {
  const typeId = presetId(companyId, "service");
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = recordWindow(page);
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).toHaveCount(0);
}

test("gives Mate a place beside the page in a wide window and lies over it in a smaller one", async ({
  page,
  companyId,
}) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("The window of a phone is never that wide");
  const errors = collectPageErrors(page);
  await page.setViewportSize(WIDE);
  await page.goto(companyPath(companyId, "/dashboard"));
  await page.waitForLoadState("networkidle");
  const alone = await box(main(page));

  await page.locator("#nav-assistant").click();
  await expect(mate(page)).toBeVisible();
  const beside = await box(main(page));
  const panel = await box(mate(page));
  expect(beside.left).toBe(alone.left);
  expect(beside.right).toBeLessThan(panel.left);
  expect(beside.width).toBeGreaterThanOrEqual(768);
  expect([panel.top, panel.bottom]).toEqual([beside.top, beside.bottom]);
  expect(await coveredControls(page)).toEqual([]);

  await mate(page).getByRole("button", { name: "Expand", exact: true }).click();
  await expect.poll(async () => (await box(mate(page))).width).toBeGreaterThan(panel.right - panel.left);
  expect(await box(main(page))).toEqual(beside);
  const { top, right, bottom } = await box(mate(page));
  expect({ top, right, bottom }).toEqual({ top: panel.top, right: panel.right, bottom: panel.bottom });
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(async () => (await box(main(page))).right < (await box(mate(page))).left).toBe(true);
  expect((await box(main(page))).width).toBeGreaterThanOrEqual(768);
  await mate(page).getByRole("button", { name: "Collapse", exact: true }).click();

  await page.setViewportSize(LESS_WIDE);
  await expect.poll(async () => (await box(main(page))).right).toBe(alone.right - 1);
  expect((await box(mate(page))).left).toBeLessThan(alone.right);

  await page.setViewportSize(WIDE);
  await expect.poll(() => box(main(page))).toEqual(beside);
  await mate(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(mate(page)).toHaveCount(0);
  expect(await box(main(page))).toEqual(alone);
  expect(errors).toEqual([]);
});

test("keeps the drawer of a record and the menus of the page beside Mate", async ({ page, companyId }) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("The window of a phone is never that wide");
  await page.setViewportSize(WIDE);
  await addService(page, companyId, "Harbour survey");
  await page.locator("#nav-assistant").click();
  await expect(mate(page)).toBeVisible();
  const panel = await box(mate(page));

  const row = recordItem(page, "Harbour survey");
  const { right, top } = await box(main(page));
  await expect(row).toBeVisible();
  await page.mouse.click(right - 6, (await box(row)).top + 12, { button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect.poll(async () => (await box(menu)).right).toBeLessThanOrEqual(panel.left);
  expect((await box(menu)).top).toBeGreaterThan(top);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await (await openItemContextMenu(page, row)).getByRole("menuitem", { name: "Open details", exact: true }).click();
  const drawer = recordWindow(page);
  await expect(drawer).toBeVisible();
  await expect.poll(async () => (await box(drawer)).right).toBeLessThanOrEqual(panel.left);
  expect(await coveredControls(page)).toEqual([]);

  await mate(page).getByRole("button", { name: "Expand", exact: true }).click();
  await expect.poll(() => coveredControls(page)).toContain("Close");
  await mate(page).getByRole("button", { name: "Collapse", exact: true }).click();
  await expect.poll(() => coveredControls(page)).toEqual([]);
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(drawer).toHaveCount(0);
});

test("puts the widest dialog and a confirmation in the middle of the page beside Mate", async ({ page, companyId }) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("The window of a phone is never that wide");
  await page.setViewportSize(WIDE);
  await page.goto(companyPath(companyId, "/dashboard"));
  await page.locator("#nav-assistant").click();
  await expect(mate(page)).toBeVisible();
  const panel = await box(mate(page));

  await page.locator("#dashboard-add-widget").click();
  const dialog = page.getByRole("dialog", { name: "Add widget", exact: true });
  await page.locator("#widget-starter-verticalBarChart").click();
  await expect(dialog).toHaveAttribute("data-overlay-surface", "dialog");
  await expect.poll(async () => (await box(dialog)).width).toBe(1024);
  const wide = await box(dialog);
  expect(wide.left).toBeGreaterThanOrEqual(0);
  expect(wide.right).toBeLessThanOrEqual(panel.left);
  expect(await coveredControls(page)).toEqual([]);

  await dialog.locator("#name").fill("Harbour survey");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Unsaved changes", exact: true });
  await expect(confirmation).toBeVisible();
  await expect
    .poll(async () => {
      const { left, right } = await box(confirmation);
      return right <= panel.left && Math.abs(left + right - wide.left - wide.right) <= 2;
    })
    .toBe(true);
  await confirmation.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("has its width from the first moment on when the page loads with Mate open", async ({ page, companyId }) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("The window of a phone is never that wide");
  await page.setViewportSize(WIDE);
  await page.goto(companyPath(companyId, "/dashboard"));
  await page.locator("#nav-assistant").click();
  await expect(mate(page)).toBeVisible();
  const { width } = await box(main(page));

  await page.addInitScript(() => {
    const watched = globalThis as WatchedPage;
    watched.pageWidths = new Set();
    const look = () => {
      const found = document.querySelector("main");
      if (found) watched.pageWidths.add(found.getBoundingClientRect().width);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(mate(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => [...(globalThis as WatchedPage).pageWidths])).toEqual([width]);

  await mate(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => [...(globalThis as WatchedPage).pageWidths])).toEqual([(await box(main(page))).width]);
});

test("lies over the page on a phone", async ({ page, companyId }) => {
  cloudOnly("Mate is part of the cloud service only");
  phoneOnly("A computer has room for both");
  await page.goto(companyPath(companyId, "/dashboard?agentChat=closed"));
  const alone = await box(main(page));
  await page.goto(companyPath(companyId, "/dashboard?agentChat=open"));
  await expect(mate(page)).toBeVisible();
  expect((await box(main(page))).width).toBe(alone.width);
});
