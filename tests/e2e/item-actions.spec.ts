import type { Page } from "@playwright/test";
import type { Client } from "pg";
import type { BrowserWorkspace } from "./workspace";

import { randomUUID } from "node:crypto";

import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { companyUrlPattern, pagePath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import {
  expectTriggerVisuallyHidden,
  FINE_HOVER,
  itemMenuLabels,
  openItemContextMenu,
  openItemMenu,
  usesTouch,
} from "./item-actions";
import { coveredBy } from "./layout-checks";
import { recordItem } from "./record-rows";
import { openSidebar, sidebarItem } from "./sidebar";

async function createRecord(page: Page, companyId: string) {
  const name = `Menu pattern ${randomUUID().slice(0, 8)}`;
  await page.goto(pagePath(page, `/records/${presetId(companyId, "organization")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await page.waitForLoadState("networkidle");
  return name;
}

test.describe("item menus on a fine pointer", () => {
  test.skip(() => usesTouch(), "Right-click and the hover trigger belong to fine pointers; touch is covered below");

  test("right-click on a record row opens the same items as its More actions trigger", async ({ page, companyId }) => {
    const errors = collectPageErrors(page);
    const name = await createRecord(page, companyId);
    const row = recordItem(page, name);
    const more = row.getByRole("button", { name: `More actions for ${name}`, exact: true });
    const moreSurface = row.locator("[data-record-row-actions]");

    await page.mouse.move(0, 0);
    await expect(moreSurface).toHaveCSS("opacity", "0");
    await row.hover();
    await expect(moreSurface).toHaveCSS("opacity", "1");
    const fromTrigger = await itemMenuLabels(page, await openItemMenu(page, more));
    expect(fromTrigger).toEqual(["Open in new tab", "Open details", "Delete"]);

    const fromRightClick = await itemMenuLabels(page, await openItemContextMenu(page, row));
    expect(fromRightClick).toEqual(fromTrigger);

    await row.getByRole("button", { name: "Edit Name", exact: true }).focus();
    await page.keyboard.press("Shift+F10");
    const fromKeyboard = page.getByRole("menu");
    await expect(fromKeyboard.getByRole("menuitem").first()).toBeFocused();
    expect(await itemMenuLabels(page, fromKeyboard)).toEqual(fromTrigger);

    const opened = await openItemContextMenu(page, row);
    await expect(opened.getByRole("menuitem", { name: "Open in new tab", exact: true })).toHaveAttribute(
      "target",
      "_blank",
    );
    await expect(opened.getByRole("menuitem", { name: "Open in new tab", exact: true })).toHaveAttribute(
      "href",
      companyUrlPattern(companyId, "/records/[^/]+/[^/]+$"),
    );
    await opened.getByRole("menuitem", { name: "Open details", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("textbox", { name: "Name", exact: false })).toHaveValue(name);
    expect(errors).toEqual([]);
  });

  test("right-click on a sidebar item opens the same items as its options trigger", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto(pagePath(page, "/dashboard"));
    await page.waitForLoadState("networkidle");
    await openSidebar(page);
    const item = sidebarItem(page, "Contacts");
    const options = item.getByRole("button", { name: "Options for Contacts", exact: true });

    await page.mouse.move(0, 0);
    await expect(options).toHaveCSS("opacity", "0");
    await item.hover();
    await expect(options).toHaveCSS("opacity", "1");
    const fromTrigger = await itemMenuLabels(page, await openItemMenu(page, options));
    expect(fromTrigger).toEqual(["Open in new tab", "Move up", "Move down", "Move to section", "Hide from sidebar"]);

    const fromRightClick = await itemMenuLabels(page, await openItemContextMenu(page, item));
    expect(fromRightClick).toEqual(fromTrigger);
    expect(errors).toEqual([]);
  });
});

test.describe("item menus on touch", () => {
  test.skip(() => !usesTouch(), "The long press belongs to touch devices");

  test("a long press opens the menu of record rows, and of sidebar items and view chips that show no trigger", async ({
    page,
    companyId,
    database,
    workspace,
  }) => {
    const errors = collectPageErrors(page);
    await database.query(
      'INSERT INTO "DataView" (id, "companyId", "userId", "surfaceKey", name, position, "updatedAt") VALUES ($1, $2, $3, $4, $5, 0, NOW())',
      [randomUUID(), companyId, workspace.userId, `records:${presetId(companyId, "organization")}`, "Key accounts"],
    );
    await page.goto(pagePath(page, "/dashboard"));
    const media = await page.evaluate(
      (queries) => Object.fromEntries(queries.map((query) => [query, window.matchMedia(query).matches])),
      [FINE_HOVER, "(pointer: coarse)", "(hover: none)", "(any-pointer: coarse)"],
    );
    test.info().annotations.push({ type: "media", description: JSON.stringify(media) });
    expect(media[FINE_HOVER]).toBe(false);

    const name = await createRecord(page, companyId);
    const row = recordItem(page, name);
    const more = row.getByRole("button", { name: `More actions for ${name}`, exact: true });
    expect(await itemMenuLabels(page, await openItemMenu(page, more))).toEqual([
      "Open in new tab",
      "Open details",
      "Delete",
    ]);
    const rowMenu = await openItemContextMenu(page, row);
    expect(await itemMenuLabels(page, rowMenu)).toEqual(["Open in new tab", "Open details", "Delete"]);

    const chip = page.locator("[data-view-chip]", { hasText: "Key accounts" });
    await expect(chip).toBeVisible();
    await expect(chip.locator("button")).toHaveCount(0);
    await expect(page.locator("[data-data-view-rail] [data-item-actions-trigger]")).toHaveCount(0);
    const chipMenu = await openItemContextMenu(page, chip);
    const chipLabels = await itemMenuLabels(page, chipMenu);
    expect(chipLabels[0]).toBe("Open in new tab");
    expect(chipLabels).toContain("Copy link");

    await page.goto(pagePath(page, "/dashboard"));
    await page.waitForLoadState("networkidle");
    await openSidebar(page);
    const item = sidebarItem(page, "Contacts");
    await expectTriggerVisuallyHidden(item.getByRole("button", { name: "Options for Contacts", exact: true }));
    const itemMenu = await openItemContextMenu(page, item);
    expect(await itemMenuLabels(page, itemMenu)).toEqual([
      "Open in new tab",
      "Move up",
      "Move down",
      "Move to section",
      "Hide from sidebar",
    ]);
    expect(errors).toEqual([]);
  });
});

/** One entry in each list that offers a menu per entry; the automation was paused by the plan, so its status is wide. */
async function fillLists(database: Client, { companyId, userId }: BrowserWorkspace) {
  const long = "for existing customers whose maintenance contracts run out at the end of the quarter";
  await database.query(
    `INSERT INTO "AutomationRule" (id,"companyId","ownerUserId",name,enabled,"disabledReason","triggerKind",trigger,effects,"updatedAt")
     VALUES ($1,$2,$3,$4,false,'planPaused','messageReceived',$5::jsonb,$6::jsonb,NOW())`,
    [
      randomUUID(),
      companyId,
      userId,
      `Touch automation ${long}`,
      JSON.stringify({ kind: "messageReceived", channel: "any" }),
      JSON.stringify([
        {
          kind: "notify",
          recipients: { ruleOwner: true, assignees: false, userIds: [] },
          notificationKind: "ruleAlert",
          title: "Touch",
        },
      ]),
    ],
  );
  await database.query(`INSERT INTO "UserRole" (id,"companyId",name,"updatedAt") VALUES ($1,$2,$3,NOW())`, [
    randomUUID(),
    companyId,
    `Touch role ${long}`,
  ]);
  await database.query(
    `INSERT INTO "Webhook" (id,"companyId",url,events,enabled,"updatedAt")
     VALUES ($1,$2,$3,ARRAY['record.created'],false,NOW())`,
    [randomUUID(), companyId, `https://hooks.example.test/touch/${long.replaceAll(" ", "-")}`],
  );
  await database.query(
    `INSERT INTO "TrashItem" ("companyId",id,kind,"targetId",label,"expiresAt","batchId")
     VALUES ($1,$2,'wikiPage',$3,$4,NOW()+interval '30 days',$5)`,
    [companyId, randomUUID(), randomUUID(), `Touch page ${long}`, randomUUID()],
  );
}

for (const screen of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
])
  test.describe(`item menus on touch, ${screen.width} px wide`, () => {
    test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium turns any project into a touch device");
    test.use({ viewport: screen, hasTouch: true, isMobile: true });

    test("a tap opens the menu of an entry, and its button covers nothing", async ({ page, database, workspace }) => {
      test.setTimeout(180000);
      const errors = collectPageErrors(page);
      const { companyId } = workspace;
      const name = await createRecord(page, companyId);
      await fillLists(database, workspace);
      const id = (key: string) => presetId(companyId, key);
      await postOk(page, "/api/v1/records/mutate", {
        expectedRevision: (await readModel(database, companyId)).revision,
        idempotencyKey: randomUUID(),
        mutation: {
          action: "create",
          typeId: id("deal"),
          fields: [
            { fieldId: id("deal.name"), value: { kind: "text", value: "Touch deal" } },
            { fieldId: id("deal.stage"), value: { kind: "select", value: id("deal.stage.new") } },
          ],
        },
      });
      const entries = "tr[data-row-id], [data-phone-rows] [data-row-id]";
      const lists = [
        { path: `/records/${id("organization")}`, rows: entries, text: name },
        {
          path: `/records/${id("deal")}?viewMode=card&groupBy=${id("deal.stage")}`,
          rows: "[data-item-id]",
          text: "Touch deal",
        },
        { path: "/automations", rows: entries, text: "Touch automation" },
        { path: "/settings/roles", rows: entries, text: "Touch role" },
        { path: "/settings/webhooks", rows: entries, text: "hooks.example.test" },
        { path: "/trash", rows: entries, text: "Touch page" },
      ];
      for (const list of lists)
        await test.step(list.path, async () => {
          await page.goto(pagePath(page, list.path));
          const row = page.locator(list.rows).filter({ hasText: list.text }).first();
          await expect(row).toBeVisible();
          await page.waitForLoadState("networkidle");
          const trigger = row.locator("[data-item-actions-trigger]");
          // The button stays at the edge of a table that is wider than the screen; its own column is the last one.
          await row.evaluate((element) => element.closest('[data-slot="table-container"]')?.scrollTo({ left: 1e4 }));
          await expect(trigger).toHaveCSS("opacity", "1");
          await expect(trigger).toBeInViewport({ ratio: 1 });
          expect.soft(await coveredBy(trigger), `${list.path}: under the button`).toEqual([]);
          const height = await row.evaluate((element) => element.getBoundingClientRect().height);
          const without = await row.evaluate((element) => {
            const actions = element.querySelectorAll<HTMLElement>("[data-record-row-actions], [data-row-actions-space]");
            for (const part of actions) part.style.display = "none";
            const { height } = element.getBoundingClientRect();
            for (const part of actions) part.style.display = "";
            return height;
          });
          expect.soft(height, `${list.path}: the button makes the row no higher`).toBeCloseTo(without, 0);
          await page.screenshot({
            path: test.info().outputPath(`touch-${screen.width}-${lists.indexOf(list)}.png`),
            animations: "disabled",
          });
          await trigger.tap();
          const menu = page.getByRole("menu");
          await expect(menu.getByRole("menuitem").first()).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(menu).toHaveCount(0);
        });
      expect(errors).toEqual([]);
    });
  });
