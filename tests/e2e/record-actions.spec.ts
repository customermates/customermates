import { randomUUID } from "node:crypto";
import { presetId } from "../../features/records/crm-preset";
import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";
import { RecordModelSchema } from "../../features/records/record-model.schema";
import { test, expect, cloudOnly, collectPageErrors, desktopOnly } from "./fixtures";
import { postOk } from "./api";
import { openItemMenu } from "./item-actions";
import { recordItem, openRecordDetails, rowActionLabels } from "./record-rows";
import { appPath, companyPath } from "./app-paths";
import { e2eAppMode } from "./workspace-switching";

/** The whole title is there, or at least 80 px of it: about ten letters. */
async function expectRoomForTitle(header: Locator, path: string) {
  const title = header.locator('[aria-current="page"] > .truncate');
  await expect
    .poll(() => title.evaluate((name) => name.clientWidth - Math.min(name.scrollWidth, 80)), path)
    .toBeGreaterThanOrEqual(0);
}

/** A tablet that stands upright: the sidebar is open and leaves the top bar about 500 px. German has the long words. */
async function openGermanTablet(page: Page, database: Client, userId: string) {
  await database.query('UPDATE "User" SET "displayLanguage"=$1::"Locale" WHERE id=$2', ["de", userId]);
  await page.setViewportSize({ width: 768, height: 1024 });
}

async function setListColor(page: Page, typeId: string, color: string) {
  const model = RecordModelSchema.parse(await postOk(page, "/api/v1/model/read", {}));
  const type = model.types.find((candidate) => candidate.id === typeId);
  if (!type) throw new Error(`List ${typeId} is missing`);
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [{ operation: "putType", type: { ...type, color } }],
  });
}

test("records list top bar orders Filter, Appearance and More actions before New and keeps Configure in the menu", async ({
  page,
  companyId,
}) => {
  desktopOnly("On a phone the menu holds everything between the filter and New");
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const header = page.locator("header.sticky");
  const controls = ["#records-filter", "#records-display-options", "#records-more", "#records-add"].map((id) =>
    header.locator(id),
  );
  for (const control of controls) await expect(control).toBeVisible();
  await expect(header.locator("#records-search")).toHaveCount(0);
  await expect(header.locator("#records-configure")).toHaveCount(0);
  const boxes = await Promise.all(controls.map((control) => control.boundingBox()));
  for (let index = 1; index < boxes.length; index += 1) expect(boxes[index - 1]!.x).toBeLessThan(boxes[index]!.x);
  const more = header.locator("#records-more");
  await expect(more).toHaveAccessibleName("More actions");
  await more.hover();
  await expect(page.getByRole("tooltip", { name: "More actions" })).toBeVisible();
  await more.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Export as JSON", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Configure Contacts", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("the top bar of a phone leaves the page title room beside at most three controls", async ({ page, companyId }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const header = page.locator("header.sticky");
  const controls = header.locator("> div").last().locator("a, button");
  const list = `/records/${presetId(companyId, "contact")}`;
  for (const [path, mainAction] of [
    [list, "New Contact"],
    ["/calendar", "Add date source"],
  ]) {
    await page.goto(companyPath(companyId, path));
    await expect(header.getByRole("button", { name: mainAction, exact: true })).toBeVisible();
    expect(await controls.count(), path).toBeLessThanOrEqual(3);
    await expectRoomForTitle(header, path);
  }

  await page.goto(companyPath(companyId, list));
  const more = header.locator("#records-more");
  await more.click();
  await page.getByRole("menuitem", { name: "Appearance", exact: true }).click();
  const appearance = page.getByRole("dialog", { name: "Appearance", exact: true });
  await expect(appearance).toBeVisible();
  await appearance.locator('[data-slot="drawer-close"]').click();
  await expect(appearance).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await expect(page.getByRole("menuitem", { name: "Configure Contacts", exact: true })).toBeVisible();
  await expect(page.locator("[data-share-public-form]")).toBeVisible();
  expect(await page.getByRole("menu").evaluate((menu) => menu.getBoundingClientRect().right)).toBeLessThanOrEqual(390);

  await page.goto(companyPath(companyId, "/automations?focus=control%3Aautomations-display-options"));
  await expect(header.locator("[data-focus-highlight]")).toBeVisible();
});

test("beside the sidebar of a tablet the top bar leaves the page title room, with long words on its buttons too", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  await openGermanTablet(page, database, workspace.userId);
  const header = page.locator("header.sticky");
  const mainAction = header.locator('[data-slot="top-bar-action"]').last();
  const word = mainAction.locator("span").first();
  for (const path of [`/records/${presetId(companyId, "contact")}`, "/settings/incoming-webhooks"]) {
    await page.goto(appPath(workspace.slug, path, "de"));
    if (e2eAppMode() !== "self-hosted") await expect(header.locator('[id$="-ask-ai"]'), path).toBeVisible();
    await expect(mainAction, path).toBeVisible();
    await expect(word, path).toBeAttached();
    await expect(word, path).toBeHidden();
    await expect(header.locator("#sidebar-trigger"), path).toHaveAttribute("aria-expanded", "true");
    await expectRoomForTitle(header, path);
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(word).toBeVisible();
});

test("beside the sidebar of a tablet an open conversation keeps its name in the top bar", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  cloudOnly("The inbox is available on Customermates Cloud only");
  const accountId = randomUUID();
  const threadId = randomUUID();
  const person = "praxis@example.test";
  const name = "Praxis am Kastanienhof";
  await database.query(
    `INSERT INTO "ConnectedAccount" (id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","updatedAt")
     VALUES ($1,$2,$3,$4,'mail','ok',true,NOW())`,
    [accountId, companyId, workspace.userId, randomUUID()],
  );
  await database.query(
    `INSERT INTO "MessagingThread" (id,"companyId","connectedAccountId","unipileThreadId",provider,state,"sharedToCrm","lastMessageAt","updatedAt")
     VALUES ($1,$2,$3,$4,'mail','closed',true,NOW(),NOW())`,
    [threadId, companyId, accountId, randomUUID()],
  );
  await database.query(
    `INSERT INTO "MessagingThreadParticipant" (id,"companyId","messagingThreadId",provider,"providerUserId",identifier,"identityLookupValue","displayName","updatedAt")
     VALUES ($1,$2,$3,'mail',$4,$4,$4,$5,NOW())`,
    [randomUUID(), companyId, threadId, person, name],
  );
  // The inbox leaves a conversation without a message at its next refresh.
  await database.query(
    `INSERT INTO "MessagingMessage" (id,"companyId","messagingThreadId","connectedAccountId","unipileMessageId",provider,direction,origin,sender,recipients,"bodyText","sentAt","updatedAt")
     VALUES ($1,$2,$3,$4,$5,'mail','inbound','unipile',$6,$7,'Guten Tag',NOW(),NOW())`,
    [
      randomUUID(),
      companyId,
      threadId,
      accountId,
      randomUUID(),
      JSON.stringify({ attendeeId: person, identifier: person, displayName: name }),
      JSON.stringify({ to: [], cc: [], bcc: [] }),
    ],
  );
  await openGermanTablet(page, database, workspace.userId);
  const header = page.locator("header.sticky");
  const state = header.locator("#inbox-thread-state");
  const words = ["Geteilte Unterhaltung", "Geschlossen"].map((word) => header.getByText(word, { exact: true }));
  const path = `/inbox?threadId=${threadId}`;
  await page.goto(appPath(workspace.slug, path, "de"));
  await expect(header.locator('[aria-current="page"]')).toContainText(name);
  await expect(state).toHaveAccessibleName("Geschlossen");
  await expect(header.locator("#sidebar-trigger")).toHaveAttribute("aria-expanded", "true");
  await expectRoomForTitle(header, path);
  for (const word of words) await expect(word).toBeHidden();

  await page.setViewportSize({ width: 1024, height: 768 });
  for (const word of words) await expect(word).toBeVisible();
});

test("customizing a record page on a phone keeps the focus on the control", async ({ page, companyId }) => {
  cloudOnly("Without the assistant and meetings, Customize and Delete stay buttons of their own");
  await page.setViewportSize({ width: 390, height: 844 });
  const name = `Phone actions ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Organization", exact: true });
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openRecordDetails(page, name);
  await drawer.getByRole("link", { name: "Open page", exact: true }).click();

  const bar = page.locator("[data-record-page-actions]");
  const more = bar.getByRole("button", { name: "More actions", exact: true });
  await expect(more).toBeVisible();
  await expect(bar.getByRole("button")).toHaveCount(2);
  await more.press("Enter");
  await page.getByRole("menuitemcheckbox", { name: "Customize", exact: true }).press("Enter");
  const done = bar.getByRole("button", { name: "Done", exact: true });
  await expect(done).toBeFocused();
  await done.press("Enter");
  await expect(more).toBeFocused();
});

test("record drawer keeps record actions icon-only in the header row next to Close", async ({ page, companyId }) => {
  const typeId = presetId(companyId, "organization");
  const name = `Header actions ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  const rail = drawer.locator('[data-slot="app-modal-actions"]');
  await expect(rail.getByRole("button", { name: "Customize", exact: true })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  await openRecordDetails(page, name);
  const customize = rail.getByRole("button", {
    name: "Customize",
    exact: true,
  });
  await expect(customize).toHaveText("");
  await expect(customize).toHaveAttribute("aria-pressed", "false");
  await customize.hover();
  await expect(page.getByRole("tooltip", { name: "Customize" })).toBeVisible();
  await expect(rail.getByRole("link", { name: "Open page", exact: true })).toBeVisible();
  const close = drawer.getByRole("button", { name: "Close", exact: true });
  const [railBox, closeBox] = await Promise.all([rail.boundingBox(), close.boundingBox()]);
  expect(Math.abs(railBox!.y + railBox!.height / 2 - (closeBox!.y + closeBox!.height / 2))).toBeLessThan(2);
  expect(railBox!.x + railBox!.width).toBeLessThan(closeBox!.x);
  await expect(drawer.locator('[data-slot="card-footer"]').getByRole("button", { name: "Delete" })).toHaveCount(0);

  await rail.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").locator("#confirm-delete").click();
  await expect(drawer).not.toBeVisible();
  await expect(recordItem(page, name)).toHaveCount(0);
});

test("single select inputs show the selected option as a chip", async ({ page, companyId }) => {
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "deal")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Deal", exact: true });
  const stage = drawer.getByRole("combobox", { name: "Stage", exact: false });
  await stage.click();
  await expect(
    page.getByRole("option", { name: "Qualified", exact: true }).locator('[data-slot="badge"]'),
  ).toBeVisible();
  await page.getByRole("option", { name: "Qualified", exact: true }).click();
  await expect(stage.locator('[data-slot="badge"]')).toHaveText("Qualified");
  await expect(stage.locator('[data-slot="badge"]')).toHaveAttribute("data-variant", "secondary");
});

test("relationship inputs keep linked chips and the record search inside one field", async ({ page, companyId }) => {
  await setListColor(page, presetId(companyId, "organization"), "info");
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "deal")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Deal", exact: true });
  const combobox = drawer.getByRole("combobox", {
    name: "Organizations",
    exact: true,
  });
  const field = combobox.locator("xpath=ancestor::*[@data-relationship-field][1]");
  await expect(field).toContainText("Link a record");
  await combobox.click();
  await page.getByRole("option", { name: "Example organization", exact: true }).click();
  const chip = field.locator("[data-relationship-chip]");
  await expect(chip).toHaveText("Example organization");
  await expect(chip).toHaveAttribute("data-variant", "info");
  await expect(field).not.toContainText("Link a record");
  const [chipBox, comboboxBox] = await Promise.all([chip.boundingBox(), combobox.boundingBox()]);
  expect(Math.abs(chipBox!.y + chipBox!.height / 2 - (comboboxBox!.y + comboboxBox!.height / 2))).toBeLessThan(4);
  await field.getByRole("button", { name: "Unlink Example organization", exact: false }).click();
  await expect(chip).toHaveCount(0);
  await expect(field).toContainText("Link a record");
});

test("record tables edit cells in place, open linked chips and offer row actions", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  desktopOnly("Table cells edit in place on the desktop table; phone rows render no cells");
  test.setTimeout(180000);
  await setListColor(page, presetId(companyId, "organization"), "info");
  const name = `Inline deal ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "deal")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Deal", exact: true });
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("combobox", { name: "Stage", exact: true }).click();
  await page.getByRole("option", { name: "New", exact: true }).click();
  await drawer.getByRole("combobox", { name: "Organizations", exact: true }).click();
  await page.getByRole("option", { name: "Example organization", exact: true }).click();
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  const row = page.getByRole("row").filter({ hasText: name });
  await expect(page.locator('[data-slot="group-header-row"]')).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Stage", exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("combobox", { name: "Group by", exact: true }).click();
  await page.getByRole("option", { name: "None", exact: true }).click();
  await page.keyboard.press("Escape");
  await row.getByRole("button", { name: "Edit Stage", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Qualified", exact: true }).click();
  await expect(row.getByRole("button", { name: "Edit Stage", exact: true })).toHaveText("Qualified");
  await expect(row.getByRole("button", { name: "Edit Value", exact: true })).toHaveCount(0);
  await expect(drawer).not.toBeVisible();

  const organizations = row
    .locator("[data-edit-surface]")
    .filter({ has: page.getByRole("button", { name: "Edit Organizations", exact: true }) });
  await expect(organizations.locator('[data-slot="badge"]')).toHaveAttribute("data-variant", "info");
  const blank = await organizations.boundingBox();
  await organizations.click({ position: { x: blank!.width - 4, y: blank!.height / 2 } });
  const picker = page.locator('[data-slot="popover-content"][data-state="open"]');
  await expect(picker.getByRole("option").last()).toHaveText("Open Example organization");
  await picker.getByRole("option", { name: "Open Example organization", exact: true }).click();
  const organization = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  await expect(organization.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Example organization");
  await organization.getByRole("button", { name: "Close", exact: true }).click();
  await expect(organization).not.toBeVisible();
  await organizations.locator("[data-chip-id]").first().click();
  await expect(organization.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Example organization");
  await expect(picker).toHaveCount(0);
  await organization.getByRole("button", { name: "Close", exact: true }).click();
  await expect(organization).not.toBeVisible();

  const more = row.getByRole("button", {
    name: `More actions for ${name}`,
    exact: true,
  });
  const moreSurface = row.locator("[data-record-row-actions]");
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      return moreSurface.evaluate((element) => getComputedStyle(element).opacity);
    })
    .toBe("0");
  await row.hover();
  await expect(moreSurface).toHaveCSS("opacity", "1");
  await test.step("the menu button covers nothing of the last column at the right end of a wide table", async () => {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 800, height: size.height });
    const table = page.locator('[data-slot="table-container"]').filter({ has: row });
    await table.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
    expect(await table.evaluate((element) => element.scrollLeft), "the table is wider than the page").toBeGreaterThan(0);
    await row.locator("td").nth(-2).hover();
    await expect(moreSurface).toHaveCSS("opacity", "1");
    const [last, menu] = await Promise.all([row.locator("td").nth(-2).boundingBox(), moreSurface.boundingBox()]);
    expect(last!.x + last!.width).toBeLessThanOrEqual(menu!.x + 1);
    expect((await row.boundingBox())!.x + (await row.boundingBox())!.width).toBeCloseTo(menu!.x + menu!.width, 0);
    await page.setViewportSize(size);
    await row.hover();
    await expect(moreSurface).toHaveCSS("opacity", "1");
  });
  expect(await rowActionLabels(page, row, name)).toEqual(["Open in new tab", "Open details", "Delete"]);
  await page.mouse.move(0, 0);
  await more.focus();
  await expect(moreSurface).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Open details", exact: true }).click();
  await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue(name);
  await drawer.locator("[data-relationship-chip]").getByRole("button", { name: "Open Example organization" }).click();
  const related = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  await expect(related.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Example organization");
  await related.getByRole("button", { name: "Close", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openItemMenu(page, more);
  const remove = page.getByRole("menuitem", { name: "Delete", exact: true });
  await expect(remove).toHaveAttribute("data-variant", "destructive");
  await remove.click();
  await page.getByRole("alertdialog").locator("#confirm-delete").click();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("record tables edit number fields in place without opening the drawer", async ({ page, companyId }) => {
  desktopOnly("Table cells edit in place on the desktop table; phone rows render no cells");
  const name = `Inline service ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "service")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Service", exact: true });
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  const row = page.getByRole("row").filter({ hasText: name });
  await row.hover();
  await row.getByRole("button", { name: "Edit Price", exact: true }).click();
  const editor = row.locator("[data-in-place-editor]");
  await expect(editor.locator("input")).toBeFocused();
  await editor.locator("input").fill("250");
  await editor.locator("input").press("Enter");
  await expect(editor).toHaveCount(0);
  await expect(row).toContainText("250");
  await expect(drawer).not.toBeVisible();
});

test("linked record chips collapse into a +N stack so rows and cards keep one height", async ({ page, companyId }) => {
  test.setTimeout(180000);
  const id = (key: string) => presetId(companyId, key);
  const model = RecordModelSchema.parse(await postOk(page, "/api/v1/model/read", {}));
  const create = async (typeKey: string, name: string, links: unknown[] = []) => {
    const result = await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: model.revision,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "create",
        typeId: id(typeKey),
        fields: [
          {
            fieldId: id(`${typeKey}.name`),
            value: { kind: "text", value: name },
          },
        ],
        links,
      },
    });
    return result.refs.find((ref: { typeId: string }) => ref.typeId === id(typeKey));
  };
  const suffix = randomUUID().slice(0, 6);
  const crowded = await create("deal", `Crowded deal ${suffix}`);
  const quiet = await create("deal", `Quiet deal ${suffix}`);
  await create("organization", `Single organization ${suffix}`, [
    {
      relationId: id("deal.organizations"),
      direction: "incoming",
      record: quiet,
    },
  ]);
  for (let index = 1; index <= 8; index += 1)
    await create("organization", `Stacked organization with a long name ${index} ${suffix}`, [
      {
        relationId: id("deal.organizations"),
        direction: "incoming",
        record: crowded,
      },
    ]);

  await page.setViewportSize({ width: 720, height: 900 });
  await page.goto(companyPath(companyId, `/records/${id("deal")}`));
  const crowdedRow = page.getByRole("row").filter({ hasText: `Crowded deal ${suffix}` });
  const quietRow = page.getByRole("row").filter({ hasText: `Quiet deal ${suffix}` });
  const organizations = crowdedRow
    .locator("[data-edit-surface]")
    .filter({ has: page.getByRole("button", { name: "Edit Organizations", exact: true }) });
  const more = organizations.locator('[data-slot="badge"]:not([aria-hidden="true"] *)').filter({ hasText: /^\+\d+$/ });
  await expect(more).toHaveCount(1);
  await expect(more).toBeVisible();
  await expect
    .poll(async () => {
      const shown = await organizations.locator('[data-chip-id]:not([aria-hidden="true"] *)').count();
      return shown + Number((await more.innerText()).slice(1));
    })
    .toBe(8);
  const [crowdedBox, quietBox] = await Promise.all([crowdedRow.boundingBox(), quietRow.boundingBox()]);
  expect(Math.abs(crowdedBox!.height - quietBox!.height)).toBeLessThan(2);
  await more.click();
  const drawer = page.getByRole("dialog").filter({ has: page.locator("[data-linked-records]") });
  await expect(drawer.getByRole("heading", { name: "Organizations", exact: true })).toBeVisible();
  await expect(drawer).toContainText("8 records");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  const blank = await organizations.boundingBox();
  await organizations.click({ position: { x: blank!.width - 4, y: blank!.height / 2 } });
  const picker = page.locator('[data-slot="popover-content"][data-state="open"]');
  await expect(picker.getByRole("option").filter({ hasText: /^Open Stacked organization/ })).toHaveCount(8);
  await page.keyboard.press("Escape");
});

test("record drawer tabs remember the last tab and flag invalid fields on other tabs", async ({ page, companyId }) => {
  const id = (key: string) => presetId(companyId, key);
  await page.goto(companyPath(companyId, `/records/${id("organization")}`));
  await openRecordDetails(page, "Example organization");
  const drawer = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  const tabs = drawer.getByRole("tablist", {
    name: "Detail panels",
    exact: true,
  });
  await expect(tabs.getByRole("tab")).toHaveText(["Overview", "Activities"]);
  const name = drawer.getByRole("textbox", { name: "Name", exact: false });
  const renamed = `Tabbed ${randomUUID().slice(0, 6)}`;
  await name.fill("");
  await tabs.getByRole("tab", { name: "Activities" }).click();
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  const overview = tabs.getByRole("tab", { name: /^Overview/ });
  await expect(overview).toHaveAttribute("data-invalid", "true");
  await expect(overview.locator("[data-tab-error-dot]")).toBeVisible();
  await expect(drawer).toBeVisible();
  await overview.click();
  await name.fill(renamed);
  await tabs.getByRole("tab", { name: "Activities" }).click();
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  await openRecordDetails(page, renamed);
  await expect(drawer.getByRole("tab", { name: "Activities" })).toHaveAttribute("data-state", "active");
  await page.setViewportSize({ width: 360, height: 800 });
  const list = drawer.locator('[data-slot="segmented-control-list"]');
  expect(await list.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
