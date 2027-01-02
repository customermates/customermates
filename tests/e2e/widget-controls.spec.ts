import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { GRID_BREAKPOINTS, GRID_COLS } from "../../app/[locale]/(protected)/w/[workspace]/dashboard/components/grid.constants";
import { DisplayType } from "../../features/widget/widget-display.schema";
import { widgetDisplayRequirement } from "../../features/widget/widget-display-rules";
import { presetId } from "../../features/records/crm-preset";
import { postOk } from "./api";
import { cloudOnly, desktopOnly, expect, phoneOnly, test, collectPageErrors } from "./fixtures";
import { itemMenuLabels, openItemContextMenu } from "./item-actions";
import { companyPath, pagePath } from "./app-paths";
import { invokesServerAction, serverActionIds } from "./server-actions";

const { Dashboard, RecordWidgets } = englishMessages;
const STEPS = {
  left: Dashboard.widgetGrid.moveLeft,
  right: Dashboard.widgetGrid.moveRight,
  up: Dashboard.widgetGrid.moveUp,
  down: Dashboard.widgetGrid.moveDown,
  wider: Dashboard.widgetGrid.wider,
  narrower: Dashboard.widgetGrid.narrower,
  taller: Dashboard.widgetGrid.taller,
  shorter: Dashboard.widgetGrid.shorter,
};

/** Number widgets in two rows: three beside each other and one below them. */
async function createFigures(page: Page, companyId: string) {
  const { revision } = await postOk(page, "/api/v1/model/read", {});
  const ids: Record<string, string> = {};
  for (const [name, layout] of Object.entries({
    First: { x: 0, y: 0, w: 4, h: 2 },
    Second: { x: 4, y: 0, w: 4, h: 2 },
    Third: { x: 8, y: 0, w: 4, h: 2 },
    Below: { x: 0, y: 2, w: 12, h: 2 },
  })) {
    const saved = await postOk(page, "/api/v1/widgets/save", {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      name,
      isTemplate: false,
      measure: {
        source: { typeId: presetId(companyId, "deal"), filters: [], relationships: [] },
        aggregation: "count",
        valueFieldId: null,
        groupBy: null,
        groupLimit: 100,
      },
      displayOptions: { displayType: "number" },
      layout,
    });
    ids[name] = saved.id;
  }
  return ids;
}

async function savedPlaces(database: Client, companyId: string, breakpoint: string) {
  const { rows } = await database.query<{ name: string; layout: Record<string, Record<"x" | "y" | "w" | "h", number>> }>(
    'SELECT name, layout FROM "Widget" WHERE "companyId"=$1 AND "deletedAt" IS NULL',
    [companyId],
  );
  return Object.fromEntries(
    rows.map(({ name, layout }) => {
      const place = layout[breakpoint];
      return [name, place && [place.x, place.y, place.w, place.h]];
    }),
  );
}

async function chooseWithKeyboard(page: Page, opener: Locator, label: string) {
  await opener.press("Shift+F10");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  const names = await menu.locator('[role="menuitem"]:not([data-disabled])').allTextContents();
  for (const name of names.slice(0, names.indexOf(label))) {
    await expect(menu.getByRole("menuitem", { name, exact: true })).toBeFocused();
    await page.keyboard.press("ArrowDown");
  }
  await expect(menu.getByRole("menuitem", { name: label, exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
}

test("moves and resizes a dashboard card with the keyboard alone, says where it is now and keeps it", async ({
  page,
  database,
  companyId,
}) => {
  desktopOnly("A phone has no keyboard to open the menu with");
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await createFigures(page, companyId);
  await page.goto(companyPath(companyId, "/dashboard"));
  const opener = page.getByRole("button", { name: RecordWidgets.dataTitle.replace("{name}", "First"), exact: true });
  const status = page.locator("[data-widget-steps-status]");
  const places = () => savedPlaces(database, companyId, "lg");
  await expect(opener).toBeAttached();
  const edit = page.getByRole("button", { name: Dashboard.widgetEditor.editTitle.replace("{name}", "First") });
  for (const button of [opener, edit]) await expect(button).toHaveAttribute("aria-keyshortcuts", "Shift+F10");
  await opener.focus();

  await opener.press("Shift+F10");
  const menu = page.getByRole("menu");
  for (const [label, possible] of [
    [STEPS.left, false],
    [STEPS.right, true],
    [STEPS.up, false],
    [STEPS.down, true],
    [STEPS.wider, true],
    [STEPS.narrower, true],
    [STEPS.taller, true],
    [STEPS.shorter, false],
  ] as const) {
    const entry = menu.getByRole("menuitem", { name: label, exact: true });
    if (possible) await expect(entry).toBeEnabled();
    else await expect(entry).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(opener).toBeFocused();

  await chooseWithKeyboard(page, opener, STEPS.right);
  await expect(opener).toBeFocused();
  await expect(status).toHaveText("First: column 5 of 12, place 2 of 4.");
  await expect.poll(places).toMatchObject({ First: [4, 0, 4, 2], Second: [0, 0, 4, 2], Third: [8, 0, 4, 2] });

  await chooseWithKeyboard(page, opener, STEPS.down);
  await expect(opener).toBeFocused();
  await expect(status).toHaveText("First: column 5 of 12, place 4 of 4.");
  await expect.poll(places).toMatchObject({ First: [4, 4, 4, 2], Below: [0, 2, 12, 2] });

  await chooseWithKeyboard(page, opener, STEPS.wider);
  await expect(status).toHaveText("First: 5 of 12 columns wide, 2 rows high.");
  await chooseWithKeyboard(page, opener, STEPS.taller);
  await expect(status).toHaveText("First: 5 of 12 columns wide, 3 rows high.");
  await expect(opener).toBeFocused();
  await expect.poll(places).toMatchObject({ First: [4, 4, 5, 3] });

  await page.reload();
  const card = page.locator(".react-grid-item").filter({ has: opener });
  const below = page
    .locator(".react-grid-item")
    .filter({ has: page.getByRole("heading", { name: "Below", exact: true }) });
  await expect
    .poll(async () => {
      const [moved, above] = [await card.boundingBox(), await below.boundingBox()];
      return moved && above && moved.y > above.y && moved.height > above.height;
    })
    .toBe(true);
  expect(errors).toEqual([]);
});

test("shows a card moved in a wide window at its new place beside Mate too, before and after a reload", async ({
  page,
  database,
  companyId,
}) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("Mate stands beside the page only in a wide window");
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const ids = await createFigures(page, companyId);
  await page.goto(companyPath(companyId, "/dashboard"));
  const opener = (name: string) =>
    page.getByRole("button", { name: RecordWidgets.dataTitle.replace("{name}", name), exact: true });
  const shownOrder = async () => {
    const cards = await Promise.all(
      Object.entries(ids).map(async ([name, id]) => {
        const card = await page.locator(`[data-focus-target="widget:${id}"]`).boundingBox();
        return { name, left: Math.round(card?.x ?? Number.NaN), top: Math.round(card?.y ?? Number.NaN) };
      }),
    );
    return cards.sort((one, other) => one.top - other.top || one.left - other.left).map(({ name }) => name);
  };
  await expect(opener("First")).toBeAttached();
  await opener("First").focus();
  await chooseWithKeyboard(page, opener("First"), STEPS.right);
  await expect.poll(() => savedPlaces(database, companyId, "lg")).toMatchObject({ First: [4, 0, 4, 2] });

  await page.locator("#nav-assistant").click();
  await expect(page.getByTestId("agent-panel")).toBeVisible();
  await expect
    .poll(async () => (await page.locator(".react-grid-layout").boundingBox())?.width)
    .toBeLessThan(GRID_BREAKPOINTS.lg);
  await expect.poll(shownOrder).toEqual(["Second", "First", "Third", "Below"]);
  expect(await savedPlaces(database, companyId, "md")).toEqual({});

  await opener("Below").focus();
  await chooseWithKeyboard(page, opener("Below"), STEPS.left);
  const arranged = { Second: [0, 0, 4, 2], First: [4, 0, 4, 2], Below: [0, 2, 4, 2], Third: [4, 2, 4, 2] };
  await expect.poll(() => savedPlaces(database, companyId, "md")).toEqual(arranged);
  await expect.poll(shownOrder).toEqual(["Second", "First", "Below", "Third"]);
  await page.reload();
  await expect(opener("First")).toBeAttached();
  await expect.poll(shownOrder).toEqual(["Second", "First", "Below", "Third"]);
  expect(errors).toEqual([]);
});

test("keeps the card in view that the keyboard moves out of the window", async ({ page, companyId }) => {
  desktopOnly("A phone has no keyboard to open the menu with");
  await page.setViewportSize({ width: 1440, height: 420 });
  await createFigures(page, companyId);
  await page.goto(companyPath(companyId, "/dashboard"));
  const opener = page.getByRole("button", { name: RecordWidgets.dataTitle.replace("{name}", "First"), exact: true });
  await expect(opener).toBeAttached();
  await opener.focus();
  for (let step = 0; step < 4; step++) await chooseWithKeyboard(page, opener, STEPS.taller);
  await chooseWithKeyboard(page, opener, STEPS.down);
  await expect(opener).toBeFocused();
  await expect(opener).toBeInViewport({ ratio: 0.5 });
});

test("offers a phone only the steps that make sense in one column, and saves them for that width", async ({
  page,
  database,
  companyId,
}) => {
  phoneOnly("The one-column grid belongs to phones");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  const ids = await createFigures(page, companyId);
  await page.reload();
  const area = page.locator(`[data-focus-target="widget:${ids.First}"] [data-item-actions]`);
  await expect(area).toBeVisible();
  const { width } = (await page.locator(".react-grid-layout").boundingBox()) ?? { width: 0 };
  expect(width).toBeLessThanOrEqual(GRID_BREAKPOINTS.sm);

  expect(await itemMenuLabels(page, await openItemContextMenu(page, area))).toEqual([
    RecordWidgets.viewData,
    Dashboard.widgetEditor.editTitle.replace("{name}", "First"),
    STEPS.up,
    STEPS.down,
    STEPS.narrower,
    STEPS.taller,
    STEPS.shorter,
  ]);

  const shownOrder = async () => {
    const tops = await Promise.all(
      Object.entries(ids).map(async ([name, id]) => {
        const card = await page.locator(`[data-focus-target="widget:${id}"]`).boundingBox();
        return { name, top: card?.y ?? Number.NaN };
      }),
    );
    return tops.sort((left, right) => left.top - right.top).map(({ name }) => name);
  };
  await expect.poll(shownOrder).toEqual(["First", "Second", "Third", "Below"]);
  const third = page.locator(`[data-focus-target="widget:${ids.Third}"] [data-item-actions]`);
  const menu = await openItemContextMenu(page, third);
  await menu.getByRole("menuitem", { name: STEPS.up, exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator("[data-widget-steps-status]")).toHaveText("Third is now at place 2 of 4.");
  await expect
    .poll(() => savedPlaces(database, companyId, "xs"))
    .toEqual({ First: [0, 0, 2, 2], Third: [0, 2, 2, 2], Second: [0, 4, 2, 2], Below: [0, 6, 2, 2] });
  expect(await savedPlaces(database, companyId, "lg")).toEqual({
    First: [0, 0, 4, 2],
    Second: [4, 0, 4, 2],
    Third: [8, 0, 4, 2],
    Below: [0, 2, 12, 2],
  });
  await page.reload();
  await expect(area).toBeVisible();
  await expect.poll(shownOrder).toEqual(["First", "Third", "Second", "Below"]);
  expect(errors).toEqual([]);
});

test("says the same step again after its save was refused", async ({ page, database, companyId }) => {
  desktopOnly("A phone has no keyboard to open the menu with");
  await page.setViewportSize({ width: 1440, height: 900 });
  await createFigures(page, companyId);
  await page.goto(companyPath(companyId, "/dashboard"));
  const opener = page.getByRole("button", { name: RecordWidgets.dataTitle.replace("{name}", "First"), exact: true });
  const status = page.locator("[data-widget-steps-status]");
  const reads = serverActionIds("app/[locale]/(protected)/w/[workspace]/dashboard/actions.ts", "refreshWidgetsAction");
  await expect(opener).toBeAttached();
  await page.waitForLoadState("networkidle");
  await database.query('UPDATE "Widget" SET version=version+1 WHERE "companyId"=$1', [companyId]);
  const readAgain = page.waitForResponse((response) => invokesServerAction(response.request(), reads));
  await opener.focus();
  await chooseWithKeyboard(page, opener, STEPS.right);
  await readAgain;
  await expect(status).toHaveText("");
  await chooseWithKeyboard(page, opener, STEPS.right);
  await expect(status).toHaveText("First: column 5 of 12, place 2 of 4.");
  await expect.poll(() => savedPlaces(database, companyId, "lg")).toMatchObject({ First: [4, 0, 4, 2] });
});

test("persists every chart style, appearance, a copied template, resizing and deletion through the unified builder", async ({
  page,
  database,
  companyId,
  isMobile,
}, testInfo) => {
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const dialog = page.getByRole("dialog");
  await page.goto(pagePath(page, `/records/${presetId(companyId, "service")}`));
  for (const [name, price] of [
    ["First category", "5"],
    ["Second category", "8"],
  ]) {
    await page.locator("#records-add").click();
    await dialog.getByRole("textbox", { name: "Name", exact: false }).fill(name);
    await dialog.getByRole("textbox", { name: "Price", exact: false }).fill(price);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).not.toBeVisible();
  }
  await page.goto(pagePath(page, "/dashboard"));
  await page.locator("#dashboard-add-widget").click();
  await dialog.locator("#widget-starter-verticalBarChart").click();
  await dialog.getByRole("button", { name: englishMessages.Dashboard.widgetEditor.kind.change, exact: true }).click();
  await expect(dialog.locator("#widget-modal-kind")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toHaveCount(0);
  await expect(dialog.locator("#widget-starter-verticalBarChart")).toBeFocused();
  expect(
    (await database.query('SELECT COUNT(*)::integer AS count FROM "Widget" WHERE "companyId"=$1', [companyId])).rows,
  ).toEqual([{ count: 0 }]);
  await dialog.locator("#widget-starter-verticalBarChart").click();
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Complete chart controls");
  await dialog.getByRole("combobox", { name: "Records from", exact: true }).click();
  await page.getByRole("option", { name: "Services", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Group by", exact: true }).click();
  await page.getByRole("option", { name: "Each record", exact: true }).click();
  await dialog.getByRole("tab", { name: "Appearance", exact: true }).click();
  await dialog.getByRole("switch", { name: "Share as a template", exact: true }).check();
  await dialog.getByRole("switch", { name: "Show overall total", exact: true }).uncheck();
  await expect(dialog.locator("svg.recharts-surface")).toBeVisible();
  await dialog.locator("#widget-modal-save").click();
  await expect(dialog).not.toBeVisible();
  const read = async (name: string) =>
    (
      await database.query(
        'SELECT id,version,"displayOptions",layout,"isTemplate",measure FROM "Widget" WHERE "companyId"=$1 AND name=$2 AND "deletedAt" IS NULL',
        [companyId, name],
      )
    ).rows;
  const saved = (await read("Complete chart controls"))[0];
  expect(saved.isTemplate).toBe(true);
  expect(saved.displayOptions.showFilters).toBe(false);
  const edit = async (name: string) => {
    const opener = page.getByRole("button", { name: `Edit ${name}`, exact: true });
    await opener.focus();
    await opener.press("Enter");
    await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toHaveValue(name);
  };
  for (const displayType of Object.values(DisplayType).filter((type) => widgetDisplayRequirement(type) === null)) {
    await test.step(`save and reload ${displayType}`, async () => {
      await edit("Complete chart controls");
      await dialog.getByRole("tab", { name: "Appearance", exact: true }).click();
      await dialog.locator(`[id="display-type-${displayType}"]`).check();
      if (displayType === DisplayType.doughnutChart)
        await dialog.getByRole("switch", { name: "Show legend", exact: true }).uncheck();
      if (![DisplayType.doughnutChart, DisplayType.radarChart].includes(displayType)) {
        await dialog.getByRole("switch", { name: "Reverse X-axis", exact: true }).check();
        if (displayType !== DisplayType.areaChart)
          await dialog.getByRole("switch", { name: "Reverse Y-axis", exact: true }).check();
      }
      await dialog.getByRole("button", { name: "Colours", exact: true }).click();
      const secondColor = page.getByRole("menuitemcheckbox", { name: "Colour 2", exact: true });
      if ((await secondColor.getAttribute("aria-checked")) !== "true") await secondColor.click();
      const firstColor = page.getByRole("menuitemcheckbox", { name: "Colour 4", exact: true });
      if ((await firstColor.getAttribute("aria-checked")) === "true") await firstColor.click();
      await page.keyboard.press("Escape");
      const save = dialog.getByRole("button", { name: "Save", exact: true });
      if ((await save.count()) > 0) {
        await save.click();
        await expect(dialog).not.toBeVisible();
      } else await page.keyboard.press("Escape");

      const options = (await read("Complete chart controls"))[0].displayOptions;
      expect(options.displayType).toBe(displayType);
      expect(options.barColors).toContain("default2");
      expect(options.barColors).not.toContain("primary1");
      if (displayType === DisplayType.doughnutChart) expect(options.showLegend).toBe(false);
      await page.reload();
      const chart = page
        .locator('[data-uid="app-card"]')
        .filter({ has: page.getByRole("heading", { name: "Complete chart controls", exact: true }) });
      await expect(
        chart
          .locator(
            displayType === DisplayType.horizontalBarChartWithLabels
              ? '[data-slot="widget-bar-row"]'
              : "svg.recharts-surface",
          )
          .first(),
      ).toBeVisible();
      await expect(chart).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`chart-${displayType}.png`), animations: "disabled" });
    });
  }
  if (!isMobile) {
    const gridItem = page
      .locator(".react-grid-item")
      .filter({ has: page.getByRole("heading", { name: "Complete chart controls", exact: true }) });
    const grid = page.locator(".react-grid-layout");
    const gridBounds = await grid.boundingBox();
    const titleBounds = await gridItem
      .getByRole("heading", { name: "Complete chart controls", exact: true })
      .boundingBox();
    if (!gridBounds || !titleBounds) throw new Error("The desktop widget drag surface is missing");
    const breakpoint =
      gridBounds.width >= GRID_BREAKPOINTS.lg
        ? "lg"
        : gridBounds.width >= GRID_BREAKPOINTS.md
          ? "md"
          : gridBounds.width >= GRID_BREAKPOINTS.sm
            ? "sm"
            : "xs";
    const beforeMove = (await read("Complete chart controls"))[0];
    const gridWidth = await grid.evaluate((node) => (node as HTMLElement).offsetWidth);
    const step = (gridWidth + 16) / GRID_COLS[breakpoint];
    const initialBounds = await gridItem.boundingBox();
    if (!initialBounds) throw new Error("The widget has no rendered geometry");
    const position = beforeMove.layout?.[breakpoint] ?? {
      x: Math.round((initialBounds.x - gridBounds.x) / step),
      y: Math.round((initialBounds.y - gridBounds.y) / 140),
      w: Math.round((initialBounds.width + 16) / step),
      h: Math.round((initialBounds.height + 16) / 140),
    };
    const direction = position.x + position.w < GRID_COLS[breakpoint] ? 1 : -1;
    const start = { x: titleBounds.x + titleBounds.width / 2, y: titleBounds.y + titleBounds.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + direction * step, start.y, { steps: 10 });
    await expect(gridItem).toHaveClass(/\breact-draggable-dragging\b/);
    await page.mouse.up();
    await expect(gridItem).not.toHaveClass(/\breact-draggable-dragging\b/);
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => (await read("Complete chart controls"))[0].layout?.[breakpoint]?.x)
      .toBe(position.x + direction);
    const moved = (await read("Complete chart controls"))[0];
    expect(moved.layout[breakpoint]).toMatchObject({ y: position.y, w: position.w, h: position.h });
    expect(moved.version).toBeGreaterThan(beforeMove.version);
    await expect
      .poll(async () => ((await gridItem.boundingBox())?.x ?? Number.NaN) - gridBounds.x)
      .toBeCloseTo(Math.round((position.x + direction) * step), 0);
    const movedBounds = await gridItem.boundingBox();
    if (!movedBounds) throw new Error("The moved widget is not visible");
    await page.reload();
    await expect(gridItem).toBeVisible();
    await expect.poll(async () => (await gridItem.boundingBox())?.x).toBeCloseTo(movedBounds.x, 0);
    expect((await read("Complete chart controls"))[0].layout).toEqual(moved.layout);
    await page.screenshot({ path: testInfo.outputPath("widget-moved.png"), animations: "disabled" });
    const handle = gridItem.locator(".react-resizable-handle-se");
    const before = JSON.stringify((await read("Complete chart controls"))[0].layout);
    const bounds = await handle.boundingBox();
    if (!bounds) throw new Error("The desktop resize handle is missing");
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 140, bounds.y + bounds.height / 2, { steps: 10 });
    await expect(gridItem).toHaveClass(/\bresizing\b/);
    await page.mouse.up();
    await expect(gridItem).not.toHaveClass(/\bresizing\b/);
    await expect.poll(async () => JSON.stringify((await read("Complete chart controls"))[0].layout)).not.toBe(before);
    const after = (await read("Complete chart controls"))[0].layout;
    await page.reload();
    expect((await read("Complete chart controls"))[0].layout).toEqual(after);
  }
  await page.locator("#dashboard-add-widget").click();
  await dialog.locator(`#widget-template-${saved.id}`).click();
  await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Complete chart controls");
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Independent copied chart");
  await dialog.getByRole("tab", { name: "Appearance", exact: true }).click();
  await dialog.getByRole("switch", { name: "Share as a template", exact: true }).uncheck();
  await dialog.locator("#widget-modal-save").click();
  await expect(dialog).not.toBeVisible();
  const copied = (await read("Independent copied chart"))[0];
  expect(copied.id).not.toBe(saved.id);
  expect(copied.measure).toEqual(saved.measure);
  expect(copied.isTemplate).toBe(false);
  await edit("Independent copied chart");
  const editBar = dialog.locator('[data-slot="unsaved-changes-bar"]');
  await expect(editBar).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Discarded chart name");
  await editBar.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Independent copied chart");
  await expect(editBar).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Edited copied chart");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(await read("Complete chart controls")).toHaveLength(1);
  await edit("Edited copied chart");
  await dialog.getByRole("button", { name: "Delete widget Edited copied chart", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText("Are you sure you want to delete “Edited copied chart”?");
  await expect(confirmation).toContainText("It moves to Trash, where you can restore it for 30 days.");
  const beforeCancel = await read("Edited copied chart");
  const originalBeforeCancel = await read("Complete chart controls");
  await confirmation.locator("#confirm-delete-cancel").click();
  await expect(confirmation).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Edited copied chart");
  expect(await read("Edited copied chart")).toEqual(beforeCancel);
  expect(await read("Complete chart controls")).toEqual(originalBeforeCancel);
  await dialog.getByRole("button", { name: "Delete widget Edited copied chart", exact: true }).click();
  await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(dialog).not.toBeVisible();
  expect(await read("Edited copied chart")).toEqual([]);
  const trashed = await database.query('SELECT kind FROM "TrashItem" WHERE "companyId"=$1 AND label=$2', [
    companyId,
    "Edited copied chart",
  ]);
  expect(trashed.rows).toEqual([{ kind: "widget" }]);
  expect(await read("Complete chart controls")).toHaveLength(1);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Complete chart controls", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Edited copied chart", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("preserves widget previews and accessible draft confirmations across responsive breakpoint changes", async ({
  page,
  database,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto(pagePath(page, `/records/${presetId(companyId, "service")}`));
  await page.locator("#records-add").click();
  const recordDrawer = page.getByRole("dialog");
  await recordDrawer.getByRole("textbox", { name: "Name", exact: false }).fill("Responsive preview source");
  await recordDrawer.getByRole("textbox", { name: "Price", exact: false }).fill("5");
  await recordDrawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(recordDrawer).toHaveCount(0);
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  const preview = page.locator('[data-widget-editor="split"] svg.recharts-surface');
  const guard = page.getByRole("alertdialog", { name: "Unsaved changes", exact: true });
  for (const [initialWidth, changedWidth, surface] of [
    [1100, 600, "dialog"],
    [600, 1100, "drawer"],
  ] as const) {
    await page.setViewportSize({ width: initialWidth, height: 900 });
    await page.locator("#dashboard-add-widget").click();
    const widget = page.getByRole("dialog", { name: "Add widget", exact: true });
    await page.getByRole("dialog").locator("#widget-starter-verticalBarChart").click();
    await expect(widget).toHaveAttribute("data-overlay-surface", surface);
    await widget.locator("#name").fill("Keep this responsive widget draft");
    await widget.getByRole("combobox", { name: "Records from", exact: true }).click();
    await page.getByRole("option", { name: "Services", exact: true }).click();
    await expect(preview).toBeVisible();
    await widget.getByRole("button", { name: "Close", exact: true }).click();
    await expect(guard).toBeVisible();
    await page.setViewportSize({ width: changedWidth, height: 900 });
    await expect(guard).toBeVisible();
    await expect(page.locator('[role="alertdialog"]')).not.toHaveAttribute("aria-hidden", "true");
    await expect(preview).toHaveCount(1);
    await guard.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(guard).toHaveCount(0);
    await expect(widget).toHaveAttribute("data-overlay-surface", surface);
    await expect(widget.locator("#name")).toHaveValue(
      "Keep this responsive widget draft",
    );
    await expect(preview).toBeVisible();
    await widget.getByRole("button", { name: "Close", exact: true }).click();
    await expect(guard).toBeVisible();
    await guard.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(guard).toHaveCount(0);
    await expect(widget).toHaveCount(0);
    expect(
      (await database.query('SELECT COUNT(*)::integer AS count FROM "Widget" WHERE "companyId"=$1', [companyId])).rows,
    ).toEqual([{ count: 0 }]);
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  expect(errors).toEqual([]);
});
