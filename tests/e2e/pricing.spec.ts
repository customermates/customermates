import { addFromConfigure, followConfigureLink, saveDrawer } from "./configure";
import { test, expect, collectPageErrors, desktopOnly } from "./fixtures";
import { presetId } from "../../features/records/crm-preset";
import { openRecordDetails, openRecordLink, recordItem, recordRows } from "./record-rows";
import { saveViewChanges } from "./view-changes";
import { companyPath } from "./app-paths";

test("edits duplicate embedded items, live and saved prices, and weighted totals through the generic UI", async ({
  page,
  database,
  companyId,
}, testInfo) => {
  desktopOnly("The sub-list table with headers, totals and in-place cells is the desktop layout");
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const dialogs = page.getByRole("dialog");
  const typeId = (key: string) => presetId(companyId, key);
  const openRecords = async (key: string) => {
    const link = page.locator(`[id="nav-records:${typeId(key)}"]`);
    if (!(await link.isVisible())) await page.locator("#sidebar-trigger").click();
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(companyPath(companyId, `/records/${typeId(key)}`));
    await expect(page.locator("#records-add")).toBeEnabled();
  };
  await page.goto(companyPath(companyId, `/records/${typeId("service")}`));
  for (const [name, price] of [
    ["Service A", "1000"],
    ["Service B", "200"],
  ]) {
    await page.locator("#records-add").click();
    await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill(name);
    await dialogs.getByRole("textbox", { name: "Price", exact: false }).fill(price);
    await dialogs.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialogs).not.toBeVisible();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
  await openRecords("deal");
  await page.locator("#records-add").click();
  await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill("Local opportunity");
  await dialogs.getByRole("combobox", { name: "Stage", exact: true }).click();
  await page.getByRole("option", { name: "Proposal", exact: true }).click();
  await dialogs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialogs).not.toBeVisible();
  await openRecordDetails(page, "Local opportunity");
  await expect(dialogs.getByRole("region", { name: "Line items" })).toBeVisible();
  for (const [name, service, quantity] of [
    ["A first", "Service A", "1"],
    ["A second", "Service A", "1"],
    ["B", "Service B", "3"],
  ]) {
    await dialogs.getByRole("button", { name: "Add Line item", exact: true }).click();
    await dialogs.getByRole("textbox", { name: "Add Line item", exact: true }).fill(name);
    await page.keyboard.press("Enter");
    const line = recordItem(page, name);
    await expect(line).toBeVisible();
    // A nested create reloads the parent; until that reload lands it is read-only (no Add row) and a row click is lost.
    await expect(dialogs.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
    await openRecordLink(recordItem(page, name));
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2);
    const child = dialogs.last();
    await child.getByRole("textbox", { name: "Quantity", exact: false }).fill(quantity);
    await child.getByRole("combobox", { name: "Service", exact: true }).click();
    await page.getByRole("option", { name: service, exact: true }).click();
    await child.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(1);
    await expect(
      recordItem(page, name),
    ).toBeVisible();
  }
  const lineItems = dialogs.getByRole("region", { name: "Line items" });
  await expect(lineItems.locator("[data-embedded-count]")).toHaveText("3");
  await expect(lineItems.locator("tbody tr")).toHaveCount(3);
  await expect(lineItems.getByRole("columnheader", { name: "Quantity", exact: false })).toBeVisible();
  await expect(lineItems.getByRole("columnheader", { name: "Amount", exact: false })).toBeVisible();
  await expect(lineItems.getByRole("columnheader", { name: "Deal", exact: true })).toHaveCount(0);
  await expect(lineItems.locator("[data-embedded-count] svg")).toBeVisible();
  await expect(lineItems.locator("[data-calculated-header]").filter({ hasText: "Amount" })).toBeVisible();
  await expect(lineItems.locator("tbody [data-calculated-field]").first()).toBeVisible();
  await expect(lineItems.getByRole("button", { name: "Edit Amount", exact: true })).toHaveCount(0);
  await expect(lineItems.locator('[data-slot="table-totals"]')).toBeVisible();
  await lineItems.getByRole("button", { name: "Add Line item", exact: true }).click();
  await lineItems.getByRole("textbox", { name: "Add Line item", exact: true }).fill("Discarded line");
  await page.keyboard.press("Escape");
  await expect(lineItems.getByRole("textbox", { name: "Add Line item", exact: true })).toHaveCount(0);
  await expect(dialogs).toHaveCount(1);
  await expect(lineItems.locator("tbody tr")).toHaveCount(3);
  const totals = async () => {
    const rows = await database.query(
      'SELECT f.definition->>\'label\' AS label,trim_scale(v."decimalValue")::text AS value FROM "RecordValue" v JOIN "RecordFieldDefinition" f ON f."companyId"=v."companyId" AND f.id=v."fieldId" WHERE v."companyId"=$1 AND v."typeId"=$2 AND f.id=ANY($3::text[])',
      [
        companyId,
        typeId("deal"),
        [typeId("deal.totalValue"), typeId("deal.totalQuantity"), typeId("deal.weightedValue")],
      ],
    );
    return Object.fromEntries(rows.rows.map((row) => [row.label, row.value]));
  };
  await expect.poll(totals).toEqual({ Value: "2600", Quantity: "5", "Weighted value": "1560" });
  await expect(
    dialogs.locator(`[data-entity-field="${typeId("deal.totalValue")}"]`).getByText("€2,600.00", { exact: true }),
  ).toBeVisible();
  await expect(lineItems.locator('[data-slot="table-totals"]').getByText("€2,600.00", { exact: true })).toBeVisible();
  await expect(dialogs.getByText("€1,560.00", { exact: true })).toBeVisible();
  await expect(
    dialogs
      .getByRole("region", { name: "Services", exact: true })
      .getByRole("button", { name: "Open Service A", exact: true }),
  ).toHaveCount(1);
  await expect(
    dialogs
      .getByRole("region", { name: "Services", exact: true })
      .getByRole("button", { name: "Open Service B", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialogs).not.toBeVisible();
  await openRecords("service");
  await openRecordDetails(page, "Service A");
  await dialogs
    .getByRole("region", { name: "Deals", exact: true })
    .getByRole("button", { name: "Where Deals comes from", exact: true })
    .click();
  const dealsPath = page.getByRole("dialog", {
    name: "Where Deals comes from",
    exact: true,
  });
  await expect(dealsPath.locator("[data-field-derivation]")).toHaveText("Through linked records · Line items → Deals");
  await expect(
    dealsPath.locator('[data-slot="app-modal-actions"]').getByRole("link", { name: "Edit in Data model", exact: true }),
  ).toBeVisible();
  await expect(dealsPath.locator("[data-field-derivation]").getByRole("link")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dealsPath).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialogs).not.toBeVisible();
  await openRecords("deal");
  await followConfigureLink(page);
  await addFromConfigure(page, "Relationship");
  await dialogs.getByRole("combobox", { name: "Connection", exact: true }).click();
  await page.getByRole("option", { name: "Through linked records", exact: true }).click();
  await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill("Offered services");
  await dialogs.getByRole("combobox", { name: "Add a relationship step", exact: true }).click();
  await page.getByRole("option", { name: "Line items", exact: true }).click();
  await dialogs.getByRole("combobox", { name: "Add a relationship step", exact: true }).click();
  await page.getByRole("option", { name: "Service", exact: true }).click();
  await saveDrawer(page);
  const configured = await database.query(
    'SELECT definition FROM "RecordTypeDefinition" WHERE "companyId"=$1 AND id=$2',
    [companyId, typeId("deal")],
  );
  const path = configured.rows[0].definition.relationshipPaths.find(
    (path: { label: string }) => path.label === "Offered services",
  );
  expect(path).toMatchObject({
    path: [
      { relationId: typeId("lineItem.deal"), direction: "incoming" },
      { relationId: typeId("lineItem.service"), direction: "outgoing" },
    ],
  });
  await openRecords("deal");
  await expect(page.getByRole("columnheader", { name: "Offered services", exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("combobox", { name: "Group by", exact: true }).click();
  await page.getByRole("option", { name: "Offered services", exact: true }).click();
  if (testInfo.project.name === "mobile") await page.locator('[data-slot="drawer-close"]').click();
  else {
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Appearance", exact: true })).toBeFocused();
  }
  await expect(recordRows(page).filter({ has: page.getByRole("button", { name: "More actions for Local opportunity", exact: true, includeHidden: true }) })).toHaveCount(2);
  await saveViewChanges(page);
  await expect
    .poll(async () => {
      const preferences = await database.query('SELECT grouping FROM "P13n" WHERE "companyId"=$1 AND "p13nId"=$2', [
        companyId,
        `records:${typeId("deal")}`,
      ]);
      return preferences.rows[0]?.grouping;
    })
    .toEqual({ field: `path:${path.id}` });
  await page.screenshot({
    path: testInfo.outputPath("relationship-path-groups.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Reset layout", exact: true }).click();
  await expect(recordRows(page).filter({ has: page.getByRole("button", { name: "More actions for Local opportunity", exact: true, includeHidden: true }) })).toHaveCount(1);
  const changeLivePrice = async (price: string) => {
    await openRecords("service");
    await openRecordDetails(page, "Service A");
    await dialogs.getByRole("textbox", { name: "Price", exact: false }).fill(price);
    await dialogs.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialogs).not.toBeVisible();
  };
  await changeLivePrice("1200");
  await expect.poll(totals).toEqual({ Value: "3000", Quantity: "5", "Weighted value": "1800" });
  await openRecords("deal");
  await openRecordDetails(page, "Local opportunity");
  for (const name of ["A first", "A second"]) {
    await openRecordLink(recordItem(page, name));
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2);
    const child = dialogs.last();
    await child.getByRole("combobox", { name: "Pricing", exact: false }).click();
    await page.getByRole("option", { name: "Saved price", exact: true }).click();
    await child.getByRole("textbox", { name: "Saved unit price", exact: false }).fill("1000");
    await child.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(1);
    // A nested save reloads the parent in the same way as a nested create.
    await expect(dialogs.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
  }
  await expect.poll(totals).toEqual({ Value: "2600", Quantity: "5", "Weighted value": "1560" });
  await openRecordLink(recordItem(page, "B"));
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2);
  await dialogs.getByRole("combobox", { name: "Pricing", exact: false }).click();
  await page.getByRole("option", { name: "Saved price", exact: true }).click();
  await dialogs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(1);
  const captured = await database.query(
    'SELECT trim_scale(v."decimalValue")::text AS value FROM "RecordValue" v JOIN "RecordValue" name ON name."companyId"=v."companyId" AND name."typeId"=v."typeId" AND name."recordId"=v."recordId" AND name."fieldId"=$3 WHERE v."companyId"=$1 AND v."fieldId"=$2 AND name."textValue"=\'B\'',
    [companyId, typeId("lineItem.savedPrice"), typeId("lineItem.name")],
  );
  expect(captured.rows).toEqual([{ value: "200" }]);
  await expect(dialogs).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: testInfo.outputPath("duplicate-saved-line-items.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(dialogs).not.toBeVisible();
  await changeLivePrice("1400");
  await expect.poll(totals).toEqual({ Value: "2600", Quantity: "5", "Weighted value": "1560" });
  await openRecords("deal");
  await openRecordDetails(page, "Local opportunity");
  await dialogs.getByRole("combobox", { name: "Stage", exact: true }).click();
  await page.getByRole("option", { name: "Lost", exact: true }).click();
  await dialogs.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(totals).toEqual({ Value: "2600", Quantity: "5", "Weighted value": "0" });
  const lines = await database.query(
    'SELECT COUNT(*)::integer AS count FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 AND "deletedAt" IS NULL',
    [companyId, typeId("lineItem")],
  );
  expect(lines.rows).toEqual([{ count: 3 }]);
  await expect(dialogs).not.toBeVisible();
  await openRecords("service");
  await openRecordDetails(page, "Service A");
  await dialogs.getByRole("button", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText("Services: 1; Line items: 2");
  await expect(confirmation).toContainText("Links removed: 4");
  await page.screenshot({
    path: testInfo.outputPath("service-deletion-preview.png"),
    fullPage: true,
    animations: "disabled",
  });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.poll(totals).toEqual({ Value: "2600", Quantity: "5", "Weighted value": "0" });
  await dialogs.getByRole("button", { name: "Delete", exact: true }).click();
  await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialogs).not.toBeVisible();
  await expect.poll(totals).toEqual({ Value: "600", Quantity: "3", "Weighted value": "0" });
  const remaining = await database.query(
    'SELECT COUNT(*)::integer AS count FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 AND "deletedAt" IS NULL',
    [companyId, typeId("lineItem")],
  );
  expect(remaining.rows).toEqual([{ count: 1 }]);
  expect(errors).toEqual([]);
});

test("refreshes the deal from in-place sub-list edits in the drawer and locks them while the deal is dirty", async ({
  page,
  companyId,
}) => {
  desktopOnly("In-place sub-list cell edits belong to the desktop table");
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const dialogs = page.getByRole("dialog");
  const typeId = (key: string) => presetId(companyId, key);
  await page.goto(companyPath(companyId, `/records/${typeId("service")}`));
  await page.locator("#records-add").click();
  await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill("Drawer service");
  await dialogs.getByRole("textbox", { name: "Price", exact: false }).fill("100");
  await dialogs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialogs).not.toBeVisible();
  await page.goto(companyPath(companyId, `/records/${typeId("deal")}`));
  await page.locator("#records-add").click();
  await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill("Drawer opportunity");
  await dialogs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialogs).not.toBeVisible();
  await openRecordDetails(page, "Drawer opportunity");
  const drawer = dialogs.first();
  const lineItems = drawer.getByRole("region", { name: "Line items" });
  const value = drawer.locator(`[data-entity-field="${typeId("deal.totalValue")}"]`);

  await lineItems.getByRole("button", { name: "Add Line item", exact: true }).click();
  await lineItems.getByRole("textbox", { name: "Add Line item", exact: true }).fill("Drawer line");
  await page.keyboard.press("Enter");
  await expect(lineItems.locator("[data-embedded-count]")).toHaveText("1");
  await expect(lineItems.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
  await openRecordLink(recordItem(page, "Drawer line"));
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2);
  const child = dialogs.last();
  await child.getByRole("combobox", { name: "Service", exact: true }).click();
  await page.getByRole("option", { name: "Drawer service", exact: true }).click();
  await child.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(1);
  await expect(value).toContainText("€100.00");

  await lineItems.getByRole("button", { name: "Edit Quantity", exact: true }).click();
  await expect(page.locator("form form")).toHaveCount(0);
  const quantity = lineItems.locator("[data-in-place-editor] input").first();
  await quantity.fill("3");
  await quantity.press("Enter");
  await expect(lineItems.getByRole("button", { name: "Edit Quantity", exact: true })).toHaveText("3");
  await expect(value).toContainText("€300.00");
  await expect(lineItems.locator('[data-slot="table-totals"]')).toContainText("€300.00");

  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Drawer opportunity renamed");
  await expect(lineItems.getByRole("button", { name: "Edit Quantity", exact: true })).toHaveCount(0);
  await expect(lineItems.getByRole("button", { name: "Add Line item", exact: true })).toHaveCount(0);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialogs).not.toBeVisible();
  await openRecordDetails(page, "Drawer opportunity renamed");
  await expect(lineItems.getByRole("button", { name: "Edit Quantity", exact: true })).toBeVisible();
  await expect(lineItems.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(lineItems.locator("[data-phone-rows]")).toBeVisible();
  await expect(lineItems.getByRole("columnheader")).toHaveCount(0);
  await expect(lineItems.locator("[data-phone-rows] [data-row-id]")).toHaveCount(1);
  await expect(lineItems.locator("[data-phone-rows] [data-chip-row]")).toBeVisible();
  expect(errors).toEqual([]);
});
