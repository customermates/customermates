import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { createRecord } from "./api";
import { pagePath } from "./app-paths";
import { columnEdge, columnHead, columnName, openColumnMenu, startColumnWidth } from "./column-head";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { itemMenuLabels, openItemContextMenu } from "./item-actions";
import { recordItem } from "./record-rows";
import { clickHydrated, expectHydrated } from "./workspace-switching";

const { Common, DataView, RecordModel } = englishMessages;
const SORT = [Common.sort.ascending, Common.sort.descending];
const MOVE = [DataView.views.moveLeft, DataView.views.moveRight];
const WIDTH = [DataView.changeWidth, DataView.resetWidth];

async function openOrganizations(page: Page, companyId: string) {
  await page.goto(pagePath(page, `/records/${presetId(companyId, "organization")}`));
  await createRecord(page, companyId, "organization", { name: "Harbour Hotel" });
  await createRecord(page, companyId, "organization", { name: "Alder Accounting" });
  await page.reload();
  await expect(recordItem(page, "Harbour Hotel")).toBeVisible();
}

const columns = (page: Page) =>
  page
    .locator("thead th[data-column-id]")
    .evaluateAll((heads) => heads.map((head) => head.getAttribute("aria-label") ?? ""));

const inlineWidth = (page: Page, column: string) =>
  columnHead(page, column).evaluate((head) => (head as HTMLElement).style.width);

test("the keyboard stops once per column, and sorts, moves, widens and hides it from there", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone shows rows and has no keyboard");
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);
  await openOrganizations(page, companyId);
  const names = await columns(page);
  expect(names.length).toBeGreaterThan(4);
  await expectHydrated(columnName(page, "Name"));

  await page.getByRole("checkbox", { name: DataView.selectAllRows, exact: true }).focus();
  const stops: string[] = [];
  for (let step = 0; step < names.length * 2 + 2; step++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const head = document.activeElement?.closest("thead th");
      return head ? `${head.getAttribute("aria-label")}: ${document.activeElement?.tagName}` : null;
    });
    if (!stop) break;
    stops.push(stop);
  }
  expect(stops).toEqual(names.map((name) => `${name}: BUTTON`));

  await columnName(page, "Name").focus();
  await page.keyboard.press("Enter");
  await expect(columnHead(page, "Name")).toHaveAttribute("aria-sort", "ascending");
  await expect(columnName(page, "Name")).toBeFocused();
  await (await openColumnMenu(page, "Name")).getByRole("menuitem", { name: SORT[1], exact: true }).press("Enter");
  await expect(columnHead(page, "Name")).toHaveAttribute("aria-sort", "descending");
  await expect(columnName(page, "Name")).toBeFocused();

  await (await openColumnMenu(page, "Name")).getByRole("menuitem", { name: MOVE[1], exact: true }).press("Enter");
  const moved = [names[1], names[0], ...names.slice(2)];
  await expect.poll(() => columns(page)).toEqual(moved);
  await expect(page.locator("[data-column-status]")).toHaveText(`Name is now at place 2 of ${names.length}.`);
  await expect(columnName(page, "Name")).toBeFocused();

  const before = (await columnHead(page, "Name").boundingBox())?.width ?? 0;
  const edge = await startColumnWidth(page, "Name");
  await expect(page.locator('[data-slot="tooltip-content"]')).toContainText(DataView.changeWidthHint);
  await edge.press("ArrowRight");
  await edge.press("Shift+ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", String(Math.round(before + 40)));
  await edge.press("Escape");
  await expect(columnName(page, "Name")).toBeFocused();
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
  await expect.poll(() => inlineWidth(page, "Name")).toBe("");

  await startColumnWidth(page, "Name");
  await edge.press("Home");
  await edge.press("Shift+ArrowRight");
  await edge.press("Enter");
  await expect(columnName(page, "Name")).toBeFocused();
  await expect.poll(() => inlineWidth(page, "Name")).toBe("110px");

  const hidden = moved[0];
  await (await openColumnMenu(page, hidden))
    .getByRole("menuitem", { name: DataView.hideColumn, exact: true })
    .press("Enter");
  await expect.poll(() => columns(page)).toEqual(moved.slice(1));
  await expect(columnName(page, "Name")).toBeFocused();
  expect(errors).toEqual([]);
});

test("the menu of a column opens with a right-click, and with a click where it cannot be sorted", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone shows rows instead of columns");
  const errors = collectPageErrors(page);
  await openOrganizations(page, companyId);
  await expectHydrated(columnName(page, "Name"));
  const everything = [...MOVE, ...WIDTH, DataView.hideColumn];
  expect(await itemMenuLabels(page, await openItemContextMenu(page, columnHead(page, "Name")))).toEqual([
    ...SORT,
    ...everything,
  ]);

  const deals = columnName(page, "Deals");
  await deals.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(page.locator('[data-column-name][aria-expanded="true"]')).toHaveText("Deals");
  expect(await itemMenuLabels(page, menu)).toEqual(everything);
  await expect(deals).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(deals).toBeFocused();

  const edge = columnEdge(page, "Name");
  await columnHead(page, "Name").hover();
  await expect(edge).toHaveCSS("opacity", "1");
  const bounds = await edge.boundingBox();
  if (!bounds) throw new Error("The edge of the column is missing");
  const width = (await columnHead(page, "Name").boundingBox())?.width ?? 0;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 60, bounds.y + bounds.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Number.parseFloat((await inlineWidth(page, "Name")) || "0"))
    .toBeCloseTo(Math.round((width + 60) * 100) / 100, 0);
  await edge.dblclick();
  await expect.poll(() => inlineWidth(page, "Name")).toBe("");
  expect(errors).toEqual([]);
});

test("Escape takes the width back in a drawer and leaves the drawer open", async ({ page, companyId }) => {
  desktopOnly("A phone shows rows instead of columns");
  const errors = collectPageErrors(page);
  await page.goto(pagePath(page, `/records/${presetId(companyId, "organization")}`));
  const organization = await createRecord(page, companyId, "organization", { name: "Drawer hotel" });
  const relationId = presetId(companyId, "deal.organizations");
  await createRecord(
    page,
    companyId,
    "deal",
    { name: "Drawer deal" },
    { links: [{ relationId, direction: "outgoing", record: organization }] },
  );
  await page.goto(pagePath(page, `/records/${organization.typeId}/${organization.recordId}`));
  const showLinked = RecordModel.showLinkedRecords.replace("{field}", "Deals");
  await clickHydrated(page.getByRole("button", { name: showLinked, exact: true }));
  const drawer = page.getByRole("dialog").filter({ has: page.locator("[data-linked-records]") });
  await expect(drawer.getByText("Drawer deal", { exact: true })).toBeVisible();

  const edge = await startColumnWidth(page, "Name");
  await edge.press("ArrowRight");
  await edge.press("Escape");
  await expect(columnName(page, "Name")).toBeFocused();
  await expect(drawer).toBeVisible();
  await expect.poll(() => inlineWidth(page, "Name")).toBe("");
  expect(errors).toEqual([]);
});

test.describe("with a finger", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium can hold a finger on the screen");
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test("a long press opens the menu of a column, and a tap sorts as before", async ({ page, companyId }) => {
    const errors = collectPageErrors(page);
    await openOrganizations(page, companyId);
    const name = columnName(page, "Name");
    await expectHydrated(name);
    await name.tap();
    await expect(columnHead(page, "Name")).toHaveAttribute("aria-sort", "ascending");
    const bounds = await name.boundingBox();
    if (!bounds) throw new Error("The name of the column is missing");
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };

    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(menu).toBeVisible();
    await expect(page.locator('thead [aria-sort="ascending"]')).toHaveCount(1);
    await menu.getByRole("menuitem", { name: SORT[1], exact: true }).tap();
    await expect(columnHead(page, "Name")).toHaveAttribute("aria-sort", "descending");
    await expect(columnEdge(page, "Name")).toHaveCSS("opacity", "1");
    expect(errors).toEqual([]);
  });
});
