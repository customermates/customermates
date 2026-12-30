import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { RecordModelSchema } from "../../features/records/record-model.schema";
import { cloudOnly, expect, test, collectPageErrors, desktopOnly } from "./fixtures";
import { openItemContextMenu } from "./item-actions";
import { requestEnd } from "./page-refreshes";
import { openSidebar } from "./sidebar";
import { pagePath } from "./app-paths";

async function revision(page: Page) {
  const response = await page.request.post("/api/v1/model/read", {
    data: {},
  });
  expect(response.status()).toBe(200);
  return RecordModelSchema.parse(await response.json()).revision;
}

test("keeps separate widget sets per dashboard view and targets a view through the API", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const dialog = page.getByRole("dialog");
  const rail = page.locator("[data-joins-top-bar]");
  await page.goto(pagePath(page, "/dashboard"));
  await expect(rail).toBeVisible();

  await rail
    .getByRole("button", {
      name: englishMessages.DataView.views.createTitle,
      exact: true,
    })
    .click();
  await page
    .getByPlaceholder(englishMessages.DataView.views.namePlaceholder)
    .fill("Site Berlin");
  await page
    .getByRole("button", {
      name: englishMessages.Common.actions.save,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/[?&]view=[0-9a-f-]{36}/);
  const viewId = new URL(page.url()).searchParams.get("view");
  expect(viewId).toBeTruthy();
  await expect(rail.getByText("Site Berlin", { exact: true })).toBeVisible();

  await page.locator("#dashboard-add-widget").click();
  await dialog.locator("#widget-starter-number").click();
  await dialog
    .getByRole("textbox", { name: "Name", exact: false })
    .fill("Berlin starter");
  await dialog.locator("#widget-modal-save").click();
  await expect(dialog).toHaveCount(0);
  const card = page.getByRole("heading", {
    name: "Berlin starter",
    exact: true,
  });
  await expect(card).toBeVisible();
  const stored = await database.query(
    'SELECT "viewId" FROM "Widget" WHERE "companyId"=$1 AND name=$2',
    [companyId, "Berlin starter"],
  );
  expect(stored.rows).toEqual([{ viewId }]);

  const berlin = rail.getByRole("link", { name: "Site Berlin", exact: true });
  await expect(berlin).toHaveAttribute("aria-current", "page");
  await berlin.click();
  await expect(berlin).toHaveAttribute("aria-current", "page");
  const main = rail.locator("#global-data-views-all");
  await expect(main).toHaveText("Main");
  await main.click();
  await expect(main).toHaveAttribute("aria-current", "page");
  await expect(page).not.toHaveURL(/[?&]view=/);
  await expect(berlin).not.toHaveAttribute("aria-current", "page");
  await expect(card).toHaveCount(0);

  const save = (name: string, target: string | null) =>
    revision(page).then((expectedRevision) =>
      page.request.post("/api/v1/widgets/save", {
        data: {
          expectedRevision,
          idempotencyKey: randomUUID(),
          name,
          isTemplate: false,
          measure: {
            source: {
              typeId: presetId(companyId, "deal"),
              filters: [],
              relationships: [],
            },
            aggregation: "count",
            valueFieldId: null,
            groupBy: null,
            groupLimit: 100,
          },
          displayOptions: { displayType: "number" },
          viewId: target,
          layout: { x: 6, y: 0, w: 3, h: 2 },
        },
      }),
    );
  const placed = await save("Berlin via API", viewId);
  expect(placed.status(), await placed.text()).toBe(200);
  expect(await placed.json()).toMatchObject({
    viewId,
    layout: { lg: { x: 6, y: 0, w: 3, h: 2 } },
  });
  const unknown = await save("Nowhere", randomUUID());
  expect(unknown.status()).toBe(404);
  expect(await unknown.text()).toContain(
    englishMessages.Common.errors.dataViewNotFound,
  );

  await page.goto(pagePath(page, `/dashboard?view=${viewId}`));
  await expect(
    page.getByRole("heading", { name: "Berlin via API", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Berlin starter", exact: true }),
  ).toBeVisible();

  await page.locator("#global-data-views-menu").click();
  await page
    .getByRole("menuitem", {
      name: englishMessages.DataView.views.delete,
      exact: true,
    })
    .click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "Delete “Site Berlin”? Its 2 widgets move to Trash with it:",
  );
  await expect
    .poll(async () =>
      (
        await confirm
          .locator("[data-delete-confirmation-details] li")
          .allTextContents()
      ).sort(),
    )
    .toEqual(["Berlin starter", "Berlin via API"]);
  await confirm
    .getByRole("button", {
      name: englishMessages.Common.actions.delete,
      exact: true,
    })
    .click();
  await expect(confirm).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]view=/);
  await expect(rail.getByText("Site Berlin", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Berlin via API", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Berlin starter", exact: true }),
  ).toHaveCount(0);
  const kept = await database.query(
    'SELECT name, "viewId" FROM "Widget" WHERE "companyId"=$1 AND name = ANY($2) ORDER BY name',
    [companyId, ["Berlin starter", "Berlin via API"]],
  );
  expect(kept.rows).toEqual([
    { name: "Berlin starter", viewId },
    { name: "Berlin via API", viewId },
  ]);

  const toast = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: englishMessages.Trash.movedToTrash });
  await toast
    .getByRole("button", { name: englishMessages.Trash.undo, exact: true })
    .click();
  await expect(rail.getByText("Site Berlin", { exact: true })).toBeVisible();
  await rail.getByText("Site Berlin", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Berlin via API", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Berlin starter", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("names the widgets of a view that is not shown and renames it from its chip context menu", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const dialog = page.getByRole("dialog");
  const rail = page.locator("[data-joins-top-bar]");
  await page.goto(pagePath(page, "/dashboard"));
  await expect(rail).toBeVisible();
  await rail
    .getByRole("button", {
      name: englishMessages.DataView.views.createTitle,
      exact: true,
    })
    .click();
  await page
    .getByPlaceholder(englishMessages.DataView.views.namePlaceholder)
    .fill("Site Hamburg");
  await page
    .getByRole("button", {
      name: englishMessages.Common.actions.save,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/[?&]view=[0-9a-f-]{36}/);
  const viewId = new URL(page.url()).searchParams.get("view");
  await page.locator("#dashboard-add-widget").click();
  await dialog.locator("#widget-starter-number").click();
  await dialog
    .getByRole("textbox", { name: "Name", exact: false })
    .fill("Hamburg starter");
  await dialog.locator("#widget-modal-save").click();
  await expect(dialog).toHaveCount(0);
  const chip = rail.getByRole("link", { name: "Site Hamburg", exact: true });
  await expect(chip).toHaveAttribute("aria-current", "page");
  await rail.locator("#global-data-views-all").click();
  await expect(page).not.toHaveURL(/[?&]view=/);
  await expect(chip).not.toHaveAttribute("aria-current", "page");

  const deleteMenu = await openItemContextMenu(page, chip);
  await deleteMenu
    .getByRole("menuitem", {
      name: englishMessages.DataView.views.delete,
      exact: true,
    })
    .click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "Delete “Site Hamburg”? Its widget moves to Trash with it:",
  );
  await expect(
    confirm.locator("[data-delete-confirmation-details] li"),
  ).toHaveText(["Hamburg starter"]);
  await confirm
    .getByRole("button", {
      name: englishMessages.Common.actions.cancel,
      exact: true,
    })
    .click();
  await expect(confirm).toHaveCount(0);

  const editMenu = await openItemContextMenu(page, chip);
  await editMenu
    .getByRole("menuitem", {
      name: englishMessages.DataView.views.editTitle,
      exact: true,
    })
    .click();
  const name = page.locator("#view-editor-name");
  await expect(name).toBeVisible();
  await expect(name).toHaveValue("Site Hamburg");
  const bar = page.locator('[data-slot="unsaved-changes-bar"]');
  await expect(bar).toHaveCount(0);
  await name.fill("Discarded site");
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(name).toHaveValue("Discarded site");
  await bar.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true }).click();
  await expect(name).toHaveValue("Site Hamburg");
  await expect(bar).toHaveCount(0);
  await name.fill("Site Bremen");
  await page
    .getByRole("button", {
      name: englishMessages.Common.actions.save,
      exact: true,
    })
    .click();
  await expect(name).toHaveCount(0);
  await expect(
    rail.getByRole("link", { name: "Site Bremen", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () =>
      (
        await database.query(
          'SELECT name FROM "DataView" WHERE "companyId"=$1 AND id=$2',
          [companyId, viewId],
        )
      ).rows,
    )
    .toEqual([{ name: "Site Bremen" }]);
  expect(errors).toEqual([]);
});

async function addStackedNumbers(database: Client, companyId: string, userId: string, count: number) {
  const ids = Array.from({ length: count }, () => randomUUID());
  for (const [index, id] of ids.entries())
    await database.query(
      'INSERT INTO "Widget" (id,"companyId","userId",name,measure,"displayOptions",layout,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())',
      [
        id,
        companyId,
        userId,
        `Stacked number ${index + 1}`,
        JSON.stringify({
          source: { typeId: presetId(companyId, "service"), filters: [], relationships: [] },
          aggregation: "count",
          valueFieldId: null,
          groupBy: null,
          groupLimit: 100,
        }),
        JSON.stringify({ displayType: "number", barColors: ["success1"] }),
        JSON.stringify({ lg: { i: id, x: 0, y: index * 2, w: 12, h: 2 } }),
      ],
    );
  return ids;
}

test("keeps the phone order of the widgets after one of them was resized on a computer", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("The widget is resized with a mouse in a wide window first");
  const errors = collectPageErrors(page);
  const ids = await addStackedNumbers(database, companyId, workspace.userId, 3);
  const card = (id: string) => page.locator(`[data-focus-target="widget:${id}"]`);
  const phoneOrder = async () => {
    const tops = await Promise.all(ids.map(async (id) => ({ id, top: (await card(id).boundingBox())?.y ?? 0 })));
    return tops.sort((left, right) => left.top - right.top).map(({ id }) => id);
  };
  const expectSamePhoneOrder = async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(pagePath(page, "/dashboard"));
    for (const id of ids) await expect(card(id)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect.poll(phoneOrder).toEqual(ids);
  };
  await expectSamePhoneOrder();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(pagePath(page, "/dashboard"));
  const last = card(ids[2]);
  await expect(last).toBeVisible();
  await page.waitForLoadState("networkidle");
  const handle = last.locator(".react-resizable-handle-e");
  await handle.hover();
  const bounds = await handle.boundingBox();
  if (!bounds) throw new Error("The resize handle is missing");
  const y = bounds.y + bounds.height / 2;
  await page.mouse.down();
  await page.mouse.move(bounds.x - 180, y, { steps: 10 });
  await expect(last).toHaveClass(/\bresizing\b/);
  await page.mouse.up();
  const saved = async () =>
    (await database.query('SELECT version,layout FROM "Widget" WHERE id=$1', [ids[2]])).rows[0];
  await expect.poll(async () => (await saved()).layout.lg.w).toBeLessThan(12);

  await expectSamePhoneOrder();
  expect(errors).toEqual([]);
});

/** Opens the dashboard from the page that is shown and holds its data back, so that the loading view stands a moment. */
async function openDashboardSlowly(page: Page, database: Client, whileLoading?: () => Promise<void>) {
  const loadingViewFetched = requestEnd(page, (request) => {
    const headers = request.headers();
    return (
      new URL(request.url()).pathname.endsWith("/dashboard") &&
      headers["next-router-prefetch"] === "1" &&
      headers["next-router-segment-prefetch"] === undefined
    );
  });
  await openSidebar(page);
  await page.locator("#nav-dashboard").hover();
  await loadingViewFetched;
  await page.evaluate(() => {
    const tops = { loading: [] as number[], page: [] as number[], pageWidths: [] as number[], watched: 0 };
    let shownAt: number | undefined;
    Object.assign(window, { cardTops: tops });
    const look = () => {
      const card = document.querySelector('[data-dashboard-card="0"], [data-focus-target^="widget:"]');
      const seen = document.querySelector("#global-data-views") ? tops.page : tops.loading;
      const top = card?.getBoundingClientRect().top;
      if (top !== undefined && seen.at(-1) !== top) seen.push(top);
      const width = card?.matches("[data-focus-target]") ? card.getBoundingClientRect().width : undefined;
      if (width !== undefined) {
        shownAt ??= performance.now();
        tops.watched = performance.now() - shownAt;
        if (tops.pageWidths.at(-1) !== width) tops.pageWidths.push(width);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await database.query("BEGIN");
  try {
    await database.query('LOCK TABLE "Widget" IN ACCESS EXCLUSIVE MODE');
    await page.locator("#nav-dashboard").click();
    await expect(page.locator("[data-dashboard-page-skeleton]")).toBeVisible();
    await expect(page.locator("#global-data-views")).toHaveCount(0);
    await page.waitForFunction(
      () => (window as unknown as { cardTops: { loading: number[] } }).cardTops.loading.length > 0,
    );
    await whileLoading?.();
  } finally {
    await database.query("COMMIT");
  }
}

async function expectOnePlaceOfTheFirstCard(page: Page, when: string) {
  await page.waitForLoadState("networkidle");
  // A card that moves to its place takes 200 ms.
  await page.waitForFunction(() => (window as unknown as { cardTops: { watched: number } }).cardTops.watched > 500);
  const tops = await page.evaluate(
    () =>
      (window as unknown as { cardTops: { loading: number[]; page: number[]; pageWidths: number[] } }).cardTops,
  );
  expect(tops.loading, `one place in the loading view ${when}`).toHaveLength(1);
  expect(tops.page, `the same place on the page ${when}`).toEqual(tops.loading);
  expect(tops.pageWidths, `one width on the page ${when}`).toHaveLength(1);
}

test("keeps the widgets where the loading view showed them once the dashboard is there", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Both widths are measured in a desktop browser");
  test.setTimeout(120000);
  const errors = collectPageErrors(page);
  const [first] = await addStackedNumbers(database, companyId, workspace.userId, 1);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(pagePath(page, "/notifications"));
    await page.waitForLoadState("networkidle");
    await openDashboardSlowly(page, database);
    await expect(page.locator(`[data-focus-target="widget:${first}"]`)).toBeVisible();
    await expectOnePlaceOfTheFirstCard(page, `at ${width} px`);
  }
  expect(errors).toEqual([]);
});

test("shows as many cards in a row while it loads as the dashboard then has, alone and beside Mate", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  cloudOnly("Mate is part of the cloud service only");
  desktopOnly("Mate stands beside the page only in a wide window");
  test.setTimeout(120000);
  const errors = collectPageErrors(page);
  const ids = await addStackedNumbers(database, companyId, workspace.userId, 4);
  for (const [index, id] of ids.entries())
    await database.query('UPDATE "Widget" SET layout=$1 WHERE id=$2', [
      JSON.stringify({ lg: { i: id, x: index * 3, y: 0, w: 3, h: 2 } }),
      id,
    ]);
  const places = (cards: Locator[]) =>
    Promise.all(
      cards.map(async (card) => {
        const { x, width } = (await card.boundingBox())!;
        return { left: Math.round(x), right: Math.round(x + width) };
      }),
    );
  await page.setViewportSize({ width: 1440, height: 900 });

  for (const besideMate of [false, true]) {
    // Resting on the link, the mouse would fetch the loading view before `openDashboardSlowly` waits for it.
    await page.mouse.move(720, 450);
    await page.goto(pagePath(page, "/notifications"));
    await page.waitForLoadState("networkidle");
    if (besideMate) {
      await page.locator("#nav-assistant").click();
      await expect(page.getByTestId("agent-panel")).toBeVisible();
    }
    let loading: { left: number; right: number }[] = [];
    await openDashboardSlowly(page, database, async () => {
      loading = await places(ids.map((_, index) => page.locator(`[data-dashboard-card="${index}"]`)));
    });
    expect(new Set(loading.map(({ left }) => left)).size).toBe(besideMate ? 2 : 4);
    const cards = ids.map((id) => page.locator(`[data-focus-target="widget:${id}"]`));
    for (const card of cards) await expect(card).toBeVisible();
    await expectOnePlaceOfTheFirstCard(page, besideMate ? "beside Mate" : "alone");
    const shown = await places(cards);
    for (const [index, { left, right }] of shown.entries()) {
      expect(Math.abs(left - loading[index].left), `left edge of card ${index + 1}`).toBeLessThanOrEqual(1);
      expect(Math.abs(right - loading[index].right), `right edge of card ${index + 1}`).toBeLessThanOrEqual(1);
    }
  }
  expect(errors).toEqual([]);
});

test("remembers the selected dashboard view when coming back from another page", async ({ page }) => {
  desktopOnly("The phone layout opens pages from the menu sheet, covered by the navigation tests");
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  const rail = page.locator("#global-data-views");
  const sidebarLink = (path: string) => page.locator(`[data-sidebar="sidebar"] a[href$="${path}"]`).first();
  const selected = () => rail.locator('[data-view-chip][aria-current="page"]');
  await page.goto(pagePath(page, "/dashboard"));
  await expect(rail).toBeVisible();

  await rail.getByRole("button", { name: englishMessages.DataView.views.createTitle, exact: true }).click();
  await page.getByPlaceholder(englishMessages.DataView.views.namePlaceholder).fill("Remembered board");
  await page.getByRole("button", { name: englishMessages.Common.actions.save, exact: true }).click();
  await expect(selected()).toHaveText("Remembered board");

  for (const [chip, expected] of [
    [null, "Remembered board"],
    ["main", null],
  ] as const) {
    if (chip === "main") await rail.locator("[data-view-chip]").first().click();
    const name = expected ?? ((await rail.locator("[data-view-chip]").first().textContent()) ?? "").trim();
    await expect(selected()).toHaveText(name);
    await page.locator('[data-sidebar="sidebar"] a[href*="/records/"]').first().click();
    await expect(page).toHaveURL(/\/records\//u);
    await sidebarLink("/dashboard").click();
    await expect(page).toHaveURL(/\/dashboard/u);
    await expect(selected()).toHaveText(name);
    await page.goto(pagePath(page, "/dashboard"));
    await expect(selected()).toHaveText(name);
  }
  expect(errors).toEqual([]);
});

