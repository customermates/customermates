import type { Client } from "pg";
import type { Page } from "@playwright/test";

import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { openItemMenu } from "./item-actions";
import { moveWithKeyboard } from "./keyboard-drag";
import {
  itemMenu,
  openCustomize,
  openSidebar,
  sectionMenu,
  sidebarItem,
  sidebarOrder,
  sidebarSection,
} from "./sidebar";

async function storedLayout(database: Client, userId: string) {
  const result = await database.query<{ settings: unknown }>(
    'SELECT settings FROM "P13n" WHERE "userId"=$1 AND "p13nId"=\'sidebar\'',
    [userId],
  );
  return result.rows[0]?.settings ?? null;
}

async function nameNewSection(page: Page, name: string) {
  const input = page.getByRole("textbox", { name: "Section name" });
  await expect(input).toBeFocused();
  await input.fill(name);
  await input.press("Enter");
  await expect(sidebarSection(page, name)).toBeVisible();
}

test("deleting a personal section asks first and moves its items to the top level in its place", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const touch = testInfo.project.name === "mobile";
  await page.goto(companyPath(workspace.companyId, "/dashboard"));
  await page.waitForLoadState("networkidle");
  await openSidebar(page);
  const initial = await sidebarOrder(page);

  await (await itemMenu(page, "Contacts")).getByRole("menuitem", { name: "Move to section", exact: true }).click();
  await page.getByRole("menuitem", { name: "New section", exact: true }).click();
  await nameNewSection(page, "Pipeline");
  await (await itemMenu(page, "Deals")).getByRole("menuitem", { name: "Move to section", exact: true }).click();
  await page.getByRole("menuitem", { name: "Pipeline", exact: true }).click();
  await (await itemMenu(page, "Deals")).getByRole("menuitem", { name: "Hide from sidebar", exact: true }).click();
  await expect(sidebarItem(page, "Deals")).toHaveCount(0);

  if (touch) await (await sectionMenu(page, "Pipeline")).getByRole("menuitem", { name: "Delete section" }).click();
  else {
    await sidebarSection(page, "Pipeline")
      .getByRole("button", { name: "Pipeline", exact: true })
      .click({ button: "right" });
    await page.getByRole("menu").getByRole("menuitem", { name: "Delete section", exact: true }).click();
  }
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Delete section “Pipeline”?");
  await expect(confirm).toContainText("hidden items stay hidden");
  await expect(confirm).toContainText("Its items move to the top level of your sidebar");
  await expect(confirm).toContainText("Contacts");
  await expect(confirm).toContainText("Deals");
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sidebarSection(page, "Pipeline")).toBeVisible();

  await (await sectionMenu(page, "Pipeline")).getByRole("menuitem", { name: "Delete section", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete section", exact: true }).click();
  await expect(sidebarSection(page, "Pipeline")).toHaveCount(0);
  await openSidebar(page);
  const order = await sidebarOrder(page);
  expect(order.slice(order.indexOf("#Data"), order.indexOf("#Data") + 2)).toEqual(["#Data", "Organizations"]);
  expect(order.slice(-2)).toEqual(["Contacts", "Trash"]);
  await expect(sidebarItem(page, "Deals")).toHaveCount(0);
  await expect
    .poll(() => storedLayout(database, workspace.userId))
    .toMatchObject({ hidden: [expect.stringMatching(/^records:/)] });

  const dialog = await openCustomize(page);
  await expect(dialog.getByRole("switch", { name: "Show Deals" })).not.toBeChecked();
  await dialog.getByRole("switch", { name: "Show Deals" }).click();
  await page.getByRole("button", { name: "Reset to default", exact: true }).click();
  const reset = page.getByRole("alertdialog");
  await expect(reset).toContainText("Other people's sidebars are not affected.");
  await reset.getByRole("button", { name: "Reset to default", exact: true }).click();
  await expect.poll(() => storedLayout(database, workspace.userId)).toBeNull();
  await openSidebar(page);
  await expect.poll(() => sidebarOrder(page)).toEqual(initial);
  expect(errors).toEqual([]);
});

test("the customize dialog reorders, renames and deletes sections with visible handles and menus", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const touch = testInfo.project.name === "mobile";
  await page.goto(companyPath(workspace.companyId, "/dashboard"));
  await page.waitForLoadState("networkidle");

  const dialog = await openCustomize(page);
  await expect(page.getByRole("button", { name: "Reset to default", exact: true })).toHaveCount(0);
  await expect(dialog).toContainText("Drag the handles to reorder items and sections");
  await expect(dialog.getByRole("button", { name: "Move Tasks", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Move section Data", exact: true })).toBeVisible();

  const dataItems = () =>
    dialog
      .locator('[data-customize-section="Data"] [data-customize-item]')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-customize-item")));
  const before = await dataItems();
  const tasks = await dialog
    .locator("[data-customize-item]")
    .filter({ has: page.getByRole("button", { name: "Move Tasks", exact: true }) })
    .getAttribute("data-customize-item");
  const announced = await moveWithKeyboard(
    page,
    dialog.getByRole("button", { name: "Move Tasks", exact: true }),
    "ArrowUp",
  );
  expect(announced).toContain(`Tasks: Data, place ${before.indexOf(tasks)} of ${before.length}.`);
  await expect.poll(async () => (await dataItems()).indexOf(tasks)).toBe(before.indexOf(tasks) - 1);

  await page.getByRole("button", { name: "New section", exact: true }).click();
  await expect(dialog).toBeVisible();
  const name = dialog.getByRole("textbox", { name: "Section name" });
  await expect(name).toBeFocused();
  await name.fill("Later");
  await name.press("Enter");
  const later = dialog.locator('[data-customize-section="Later"]');
  await expect(later).toContainText("Drag items here or use Move to section");

  if (!touch) {
    const handle = dialog.getByRole("button", { name: "Move Contacts", exact: true });
    // The new section is appended below the dialog's fold; a user scrolls to it before dragging. Firefox drops mouse
    // events outside the viewport, so a drag to an off-screen point never ends there.
    await later.locator("ul").scrollIntoViewIfNeeded();
    await expect(handle).toBeInViewport();
    const from = await handle.boundingBox();
    const to = await later.locator("ul").boundingBox();
    if (!from || !to) throw new Error("Drag source and target must be visible");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(later.locator("[data-customize-item]")).toHaveCount(1);
  } else {
    await openItemMenu(page, dialog.getByRole("button", { name: "Options for Contacts", exact: true }));
    // A click moves a mouse in one jump from the entry to the submenu on its left, and a submenu closes when the mouse
    // leaves it like that. A finger taps.
    await page.getByRole("menuitem", { name: "Move to section", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Later", exact: true }).tap();
    await expect(later.locator("[data-customize-item]")).toHaveCount(1);
  }

  await later.getByRole("button", { name: "Later", exact: true }).click();
  const rename = dialog.getByRole("textbox", { name: "Section name" });
  await rename.fill("Someday");
  await rename.press("Enter");
  const someday = dialog.locator('[data-customize-section="Someday"]');
  await expect(someday).toBeVisible();

  await openItemMenu(page, someday.getByRole("button", { name: "Options for Someday", exact: true }));
  await page.getByRole("menuitem", { name: "Delete section", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Contacts");
  await confirm.getByRole("button", { name: "Delete section", exact: true }).click();
  await openSidebar(page);
  await expect(sidebarSection(page, "Someday")).toHaveCount(0);
  await expect(sidebarItem(page, "Contacts")).toBeVisible();
  await expect
    .poll(async () => JSON.stringify(await storedLayout(database, workspace.userId)))
    .not.toContain("Someday");
  expect(errors).toEqual([]);
});

test("items move to the top level and the seeded Data section can be renamed, deleted and reset", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(workspace.companyId, "/dashboard"));
  await page.waitForLoadState("networkidle");
  await openSidebar(page);
  const initial = await sidebarOrder(page);
  expect(initial.at(-1)).toBe("Trash");
  const topLevel = () =>
    page
      .locator("[data-sidebar-top-level] [data-sidebar-item]")
      .evaluateAll((items) =>
        items.map((item) => item.querySelector("span.truncate")?.textContent?.trim() ?? ""),
      );

  await (await itemMenu(page, "Contacts")).getByRole("menuitem", { name: "Move to section", exact: true }).click();
  await page.getByRole("menuitem", { name: "Top level", exact: true }).click();
  await expect.poll(topLevel).toEqual(["Trash", "Contacts"]);
  await expect(sidebarSection(page, "Data")).not.toContainText("Contacts");
  await page.screenshot({ path: testInfo.outputPath("sidebar-top-level-light.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: testInfo.outputPath("sidebar-top-level-dark.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "light" });

  await (await sectionMenu(page, "Data")).getByRole("menuitem", { name: "Rename", exact: true }).click();
  await nameNewSection(page, "Lists");
  await expect(sidebarSection(page, "Data")).toHaveCount(0);
  await expect
    .poll(async () => JSON.stringify(await storedLayout(database, workspace.userId)))
    .toContain('"id":"data","name":"Lists"');

  await (await sectionMenu(page, "Lists")).getByRole("menuitem", { name: "Delete section", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Its items move to the top level of your sidebar");
  await confirm.getByRole("button", { name: "Delete section", exact: true }).click();
  await expect(sidebarSection(page, "Lists")).toHaveCount(0);
  await openSidebar(page);
  const flattened = await sidebarOrder(page);
  expect(flattened).not.toContain("#Data");
  expect(flattened.slice(flattened.indexOf("Organizations"), flattened.indexOf("Organizations") + 2)).toEqual([
    "Organizations",
    "Deals",
  ]);

  await page.reload();
  await page.waitForLoadState("networkidle");
  await openSidebar(page);
  expect(await sidebarOrder(page)).toEqual(flattened);

  const dialog = await openCustomize(page);
  await expect(dialog.locator('[data-customize-section="Data"]')).toHaveCount(0);
  await expect(dialog.locator("[data-customize-top-level]").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("customize-top-level.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Reset to default", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to default", exact: true }).click();
  await expect.poll(() => storedLayout(database, workspace.userId)).toBeNull();
  await openSidebar(page);
  await expect.poll(() => sidebarOrder(page)).toEqual(initial);
  expect(errors).toEqual([]);
});
