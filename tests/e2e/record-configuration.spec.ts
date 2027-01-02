import type { Page } from "@playwright/test";
import type { Client } from "pg";
import { restoreFromTrash, deleteFromTrashPermanently } from "./trash";
import { presetId } from "../../features/records/crm-preset";
import { recordChannelsField } from "../../features/records/record-channels";
import { addChannelsField, addFromConfigure, configureListCard, configureRow, configureTopBar, deleteFromDrawer, deleteSelectedList, expectConfigureOverview, followConfigureLink, openConfigure, openConfigureRow, openConfigureTab, openDrawerTab, saveDrawer, saveGeneral, selectConfigureList } from "./configure";
import { calculationChip, calculationFlow, chooseValueSource, pickFixedValue, pickOption } from "./calculation-flow";
import { anyWorkspaceUrlPattern, companyPath, companyUrlPattern } from "./app-paths";
import { expect, test, collectPageErrors } from "./fixtures";
import { readModel } from "./api";
import { recordItem } from "./record-rows";

async function applyConfiguration(page: Page) {
  await saveDrawer(page);
}

async function openRecordList(page: Page, typeId: string) {
  const link = page.locator(`[id="nav-records:${typeId}"]`);
  if (!(await link.isVisible())) await page.locator("#sidebar-trigger").click();
  await link.click();
  await expect(page).toHaveURL(anyWorkspaceUrlPattern(`/records/${typeId}$`));
}

async function createList(page: Page, name: string) {
  await openConfigure(page);
  await addFromConfigure(page, "List");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name", exact: false }).first().fill(name);
  await expect(dialog.getByRole("switch", { name: "Enable channels", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL(anyWorkspaceUrlPattern("/records/[a-f0-9-]+$"));
  const typeId = new URL(page.url()).pathname.split("/").at(-1);
  if (!typeId) throw new Error("The created list route did not contain its identity");
  return typeId;
}

test("adds contact details as a field, keeps its settings, deletes, restores and permanently deletes it", async ({
  page,
  database,
  companyId,
}, testInfo) => {
  test.setTimeout(300000);
  const errors = collectPageErrors(page);
  const contactTypeId = presetId(companyId, "contact");
  const dialog = page.getByRole("dialog");
  const confirmation = page.getByRole("alertdialog");
  const channelsOf = async (typeId: string) => recordChannelsField(await readModel(database, companyId), typeId);
  await page.goto(companyPath(companyId, `/records/${contactTypeId}`));
  const configure = page
    .getByRole("link", { name: "Data model", exact: true })
    .and(page.locator("#nav-configure-records"));
  if (!(await configure.isVisible())) await page.locator("#sidebar-trigger").click();
  await configure.click();
  await expect(page).toHaveURL(companyUrlPattern(companyId, "/configure$"));
  await expectConfigureOverview(page);
  if (!testInfo.project.use.isMobile)
    await expect(
      page.locator(`[data-configure-graph-field="${presetId(companyId, "capability.identity")}"]`),
    ).toContainText("Contact details");
  await configureListCard(page, "Contacts").click();
  await expect(page.getByRole("heading", { level: 1, name: "Contacts", exact: true })).toBeVisible();
  const general = page.getByRole("region", { name: "General", exact: true });
  await expect(general.getByRole("switch", { name: "Enable channels", exact: true })).toHaveCount(0);
  await expect(general.getByRole("switch", { name: "Use a social profile's picture", exact: true })).toHaveCount(0);
  const before = await channelsOf(contactTypeId);
  expect(before).toMatchObject({ valueType: "channels", archived: false, format: { providerAvatar: true } });
  await openConfigureRow(page, "Fields", "Contact details");
  await expect(dialog.getByRole("combobox", { name: "Value type", exact: true })).toContainText("Contact details");
  await expect(dialog.getByRole("combobox", { name: "Value type", exact: true })).toBeDisabled();
  await dialog.getByRole("switch", { name: "Use a social profile's picture", exact: true }).uncheck();
  await saveDrawer(page);
  expect(await channelsOf(contactTypeId)).toMatchObject({ ...before, format: { providerAvatar: false } });

  const customTypeId = await createList(page, "Candidates");
  expect(await channelsOf(customTypeId)).toBeUndefined();
  await addChannelsField(page, customTypeId);
  expect(await channelsOf(customTypeId)).toMatchObject({
    label: "Contact details",
    valueType: "channels",
    archived: false,
    format: { onClick: "open", providerAvatar: false },
  });
  await configureTopBar(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Relationship", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Contact details", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openConfigureTab(page, "Fields");
  await openConfigureRow(page, "Fields", "Contact details");
  await dialog.getByRole("button", { name: "Delete field", exact: true }).click();
  await expect(confirmation).toContainText("Delete Contact details?");
  await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(async () => (await channelsOf(customTypeId))?.archived).toBe(true);
  await expect(configureRow(page, "Fields", "Contact details")).toHaveCount(0);
  await openRecordList(page, customTypeId);
  await page.locator("#records-add").click();
  await expect(dialog.getByRole("combobox", { name: "Add phone, email or profile", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();

  await restoreFromTrash(page, "Contact details");
  await expect.poll(async () => (await channelsOf(customTypeId))?.archived).toBe(false);
  await openRecordList(page, customTypeId);
  await page.locator("#records-add").click();
  await expect(dialog.getByRole("combobox", { name: "Add phone, email or profile", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();

  await followConfigureLink(page);
  await openConfigureTab(page, "Fields");
  await openConfigureRow(page, "Fields", "Contact details");
  await deleteFromDrawer(page, "Delete field");
  await expect.poll(async () => (await channelsOf(customTypeId))?.archived).toBe(true);
  await deleteFromTrashPermanently(page, "Contact details");
  await expect.poll(async () => channelsOf(customTypeId)).toBeUndefined();
  await openConfigure(page, customTypeId);
  await openConfigureTab(page, "Fields");
  await expect(configureRow(page, "Fields", "Contact details")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("channels-field-deleted.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});

test("edits a linear calculation and restores deleted fields and a list", async ({
  page,
  database,
  companyId,
}, testInfo) => {
  test.setTimeout(300000);
  const errors = collectPageErrors(page);
  const name = "Research budgets";
  const typeId = await createList(page, name);
  const dialog = page.getByRole("dialog");
  await followConfigureLink(page);
  await addFromConfigure(page, "Field");
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Budget");
  await dialog.getByRole("combobox", { name: "Value type", exact: true }).click();
  await page.getByRole("option", { name: "Number", exact: true }).click();
  await applyConfiguration(page);
  await addFromConfigure(page, "Field");
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Double budget");
  await chooseValueSource(page, "Calculated from this record");
  await openDrawerTab(page, "Calculation");
  await expect(dialog.getByRole("combobox", { name: "Value type", exact: true })).toHaveCount(0);
  await pickOption(page, calculationChip(page, "pick-value").first(), "Budget");
  await dialog.getByRole("button", { name: "Add input", exact: true }).click();
  await pickOption(page, calculationChip(page, "operation"), "Multiply");
  await pickFixedValue(page, calculationChip(page, "pick-value").first(), "2");
  await expect(calculationChip(page, "pick-value")).toHaveCount(0);
  await expect(page.getByRole("dialog").locator("[data-calculation-sentence]")).toContainText("Budget × 2");
  await expect(calculationFlow(page).locator('[data-calculation-node="result"]')).toContainText("Number");
  await page.screenshot({ path: testInfo.outputPath("calculation-flow-editor.png"), animations: "disabled" });
  await applyConfiguration(page);
  const model = await readModel(database, companyId);
  const budget = model.fields.find((field) => field.typeId === typeId && field.label === "Budget");
  const doubled = model.fields.find((field) => field.typeId === typeId && field.label === "Double budget");
  expect(doubled?.behavior).toEqual({
    kind: "formula",
    expression: {
      kind: "operation",
      operator: "multiply",
      arguments: [
        { kind: "field", fieldId: budget?.id },
        { kind: "literal", value: { kind: "decimal", value: "2", currency: null } },
      ],
    },
  });
  await openRecordList(page, typeId);
  await page.locator("#records-add").click();
  await dialog.getByRole("textbox", { name, exact: false }).fill("Pilot research");
  await dialog.getByRole("textbox", { name: "Budget", exact: true }).fill("12.5");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const calculated = await database.query(
    'SELECT state,trim_scale("decimalValue")::text AS value FROM "RecordValue" WHERE "companyId"=$1 AND "typeId"=$2 AND "fieldId"=$3',
    [companyId, typeId, doubled?.id],
  );
  expect(calculated.rows).toEqual([{ state: "value", value: "25" }]);
  await page.reload();
  await expect(recordItem(page, "Pilot research")).toBeVisible();
  await followConfigureLink(page);
  await openConfigureRow(page, "Fields", "Double budget");
  await deleteFromDrawer(page, "Delete field");
  await expect(configureRow(page, "Fields", "Double budget")).toHaveCount(0);
  await restoreFromTrash(page, "Double budget");
  expect((await readModel(database, companyId)).fields.find((field) => field.id === doubled?.id)).toMatchObject({
    archived: false,
    behavior: doubled?.behavior,
  });
  await openConfigure(page);
  await selectConfigureList(page, name);
  await deleteSelectedList(page);
  await expect(configureListCard(page, name)).toHaveCount(0);
  await restoreFromTrash(page, name);
  expect((await readModel(database, companyId)).types.find((type) => type.id === typeId)).toMatchObject({
    archived: false,
    pluralLabel: name,
  });
  await openRecordList(page, typeId);
  await expect(recordItem(page, "Pilot research")).toBeVisible();
  await expect(recordItem(page, "Pilot research")).toContainText("25");
  await page.screenshot({ path: testInfo.outputPath("restored-custom-record.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});
