import { randomUUID } from "node:crypto";
import type { Locator, Page, Request } from "@playwright/test";
import type { Client } from "pg";
import { presetId } from "../../features/records/crm-preset";
import { recordColumns } from "../../features/records/record-columns";
import { RecordDtoSchema, RecordModelSchema } from "../../features/records/record-model.schema";
import { RecordOperationResultSchema } from "../../features/records/record-query.schema";
import { anyWorkspaceUrlPattern, companyPath, companyUrlPattern, pagePath, publicPath } from "./app-paths";
import { expect, test, collectPageErrors, desktopOnly } from "./fixtures";
import { createRecord, postOk } from "./api";
import { holdServerActions, invokesServerAction, serverActionIds } from "./server-actions";
import { openItemMenu } from "./item-actions";
import { openSidebar } from "./sidebar";
import { chooseTopBarAction } from "./top-bar";
import {
  openRecordDetails,
  openRecordLink,
  recordItem,
  recordWindow,
  rowActionFocusTarget,
  rowActionLabels,
  runRowAction,
} from "./record-rows";

async function readModel(page: Page) {
  return RecordModelSchema.parse(await postOk(page, "/api/v1/model/read", {}));
}

async function createLabList(page: Page, contactTypeId: string) {
  const model = await readModel(page);
  const input = { kind: "input" as const };
  const field = (id: string, label: string, valueType: string, position: number, extra: object = {}) => ({
    operation: "putField",
    field: { id, typeId: "$lab", label, valueType, position, required: false, archived: false, options: [], behavior: input, ...extra },
  });
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [
      { operation: "createType", reference: "$lab", label: "Lab item", pluralLabel: "Lab items", description: "", icon: "folder", embedded: false, accessPresetId: null },
      field("$text", "Text", "text", 2),
      field("$number", "Number", "number", 3),
      field("$money", "Money", "currency", 4, { format: { currency: "EUR" } }),
      field("$date", "Date", "date", 5),
      field("$select", "Choice", "select", 6, {
        options: [
          { id: "alpha", label: "Alpha", color: "success", attributes: [] },
          { id: "beta", label: "Beta", color: "warning", attributes: [] },
        ],
      }),
      field("$member", "Owner", "member", 7),
      field("$bool", "Done", "boolean", 8),
      field("$website", "Website", "url", 9),
      field("$websites", "Websites", "url", 11, { multiple: true }),
      field("$double", "Double", "number", 10, {
        behavior: {
          kind: "formula",
          expression: {
            kind: "operation",
            operator: "multiply",
            arguments: [
              { kind: "field", fieldId: "$number" },
              { kind: "literal", value: { kind: "decimal", value: "2", currency: null } },
            ],
          },
        },
      }),
      {
        operation: "putRelationship",
        relationship: {
          id: "$contacts",
          sourceTypeId: "$lab",
          targetTypeId: contactTypeId,
          sourceLabel: "Contacts",
          targetLabel: "Lab items",
          sourceCardinality: "many",
          targetCardinality: "many",
          onSourceDelete: "unlink",
          onTargetDelete: "unlink",
          messagesOnSource: false,
          messagesOnTarget: false,
          archived: false,
        },
      },
    ],
  });
  const next = await readModel(page);
  const type = next.types.find((candidate) => candidate.pluralLabel === "Lab items");
  if (!type) throw new Error("The lab list is missing");
  const result = RecordOperationResultSchema.parse(
    await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: next.revision,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "create",
        typeId: type.id,
        fields: [{ fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab one" } }],
      },
    }),
  );
  if (result.status !== "completed") throw new Error("The lab record must be created synchronously");
  const firstName = next.fields.find((field) => field.typeId === contactTypeId && field.label === "First name");
  if (!firstName) throw new Error("The contact first name field is missing");
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: next.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId: contactTypeId,
      fields: [{ fieldId: firstName.id, value: { kind: "text", value: "Lab contact" } }],
    },
  });
  return type.id;
}

async function createLabItems(page: Page, typeId: string, names: string[]) {
  const model = await readModel(page);
  const primaryFieldId = model.types.find((type) => type.id === typeId)?.primaryFieldId;
  for (const name of names) {
    await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: model.revision,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "create",
        typeId,
        fields: [{ fieldId: primaryFieldId, value: { kind: "text", value: name } }],
      },
    });
  }
}

async function showColumns(
  database: Client,
  { companyId, userId }: { companyId: string; userId: string },
  page: Page,
  typeId: string,
  labels: string[],
) {
  const columns = recordColumns(typeId, await readModel(page));
  const shown = labels.map((label) => {
    const column = columns.find((candidate) => candidate.label === label);
    if (!column) throw new Error(`The column ${label} is missing`);
    return column.id;
  });
  const hidden = columns.map(({ id }) => id).filter((id) => !shown.includes(id));
  await database.query(
    'INSERT INTO "P13n" (id,"companyId","userId","p13nId","columnOrder","hiddenColumns","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW())',
    [randomUUID(), companyId, userId, `records:${typeId}`, shown, hidden],
  );
}

const RECORD_ACTIONS = "app/[locale]/(protected)/w/[workspace]/records/actions.ts";

function rowIds(rows: Locator) {
  return rows.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-row-id") ?? ""));
}

async function openFirstCell(rows: Locator, label = "Name") {
  const row = rows.first();
  await row.getByRole("button", { name: `Edit ${label}`, exact: true }).press("Enter");
  await expect(row.locator("[data-in-place-editor] input, [data-in-place-editor] textarea").first()).toBeFocused();
}

async function typeOverCell(page: Page, value: string) {
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(value);
}

async function storedValues(page: Page, typeId: string, recordIds: string[], fieldIds: string[]) {
  const records = await Promise.all(
    recordIds.map(async (recordId) =>
      RecordDtoSchema.parse(await postOk(page, "/api/v1/records/read", { typeId, recordId })),
    ),
  );
  return records.map(({ fields }) =>
    fieldIds.map((fieldId) => {
      const result = fields.find((field) => field.fieldId === fieldId)?.result;
      return result?.state === "value" && "value" in result.value ? result.value.value : null;
    }),
  );
}

test("rows and cards open the record drawer and keep the existing row actions", async ({
  page,
  companyId,
}) => {
  const typeId = presetId(companyId, "organization");
  const name = `Round three ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);

  const row = recordItem(page, name);
  expect(await rowActionLabels(page, row, name)).toEqual(["Open in new tab", "Open details", "Delete"]);
  await runRowAction(page, row, name, "Open details");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}(\\?|$)`));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();

  await runRowAction(page, row, name, "Open details");
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}(\\?|$)`));
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue(name);
  await expect(drawer.getByRole("heading", { name, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("record drawer shows an unsaved-changes bar only while edits are pending and guards closing", async ({
  page,
  companyId,
}, testInfo) => {
  const typeId = presetId(companyId, "organization");
  const name = `Cancel guard ${randomUUID().slice(0, 8)}`;
  const draft = `${name} unsaved`;
  const saved = `${name} saved`;
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog");
  const input = drawer.getByRole("textbox", { name: "Name", exact: false });
  const bar = drawer.locator("[data-slot='unsaved-changes-bar']");
  const cancel = bar.getByRole("button", { name: "Cancel", exact: true });
  const save = bar.getByRole("button", { name: "Save", exact: true });
  await expect(drawer.locator("[data-slot='form-footer-actions']")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await input.fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const moreActions = rowActionFocusTarget(recordItem(page, name), name);

  await openRecordDetails(page, name);
  await expect(input).toHaveValue(name);
  await expect(drawer.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await expect(drawer.locator("[data-slot='form-footer-actions']")).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("record-drawer-clean.png"), animations: "disabled" });
  const cleanTop = (await input.boundingBox())?.y;

  await input.fill(draft);
  await expect(bar).toBeVisible();
  await expect(drawer.getByRole("status").filter({ hasText: "Unsaved changes" })).toHaveCount(1);
  expect((await input.boundingBox())?.y).toBe(cleanTop);
  await page.screenshot({ path: testInfo.outputPath("record-drawer-unsaved-bar.png"), animations: "disabled" });
  await cancel.click();
  await expect(bar).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await expect(input).toHaveValue(name);

  await input.fill(draft);
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  const guard = page.getByRole("alertdialog");
  await expect(guard).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("record-drawer-discard.png"), animations: "disabled" });
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(guard).not.toBeVisible();
  await expect(input).toHaveValue(draft);
  await expect(bar).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(guard).not.toBeVisible();
  await expect(drawer).not.toBeVisible();
  await expect(moreActions).toBeFocused();
  await page.reload();
  await openRecordDetails(page, name);
  await expect(input).toHaveValue(name);
  await expect(bar).toHaveCount(0);

  await input.fill(saved);
  await save.click();
  await expect(bar).toHaveCount(0);
  await expect(drawer).not.toBeVisible();
  await page.reload();
  await openRecordDetails(page, saved);
  await expect(input).toHaveValue(saved);
  await expect(bar).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a new record starts in its name, an open one on its window without a browser outline, and controls keep the focus ring", async ({
  page,
  companyId,
}) => {
  const typeId = presetId(companyId, "organization");
  const name = `Focus ${randomUUID().slice(0, 8)}`;
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = page.locator('[role="dialog"][data-state="open"]');
  const nameInput = drawer.getByRole("textbox", { name: "Name", exact: false });
  await expect(nameInput).toBeFocused();
  await nameInput.fill(name);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openRecordDetails(page, name);
  await expect(drawer).toHaveAccessibleName(name);
  await expect(drawer).toBeFocused();
  await expect
    .poll(() =>
      drawer.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          focused: document.activeElement === element,
          outline: style.outlineStyle === "none" || style.outlineWidth === "0px",
          ringless: ["", "0 0 #0000"].includes(style.getPropertyValue("--tw-ring-shadow").trim()),
        };
      }),
    )
    .toEqual({ focused: true, outline: true, ringless: true });

  const mark = await (async () => {
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press("Tab");
      const state = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active.tagName !== "BUTTON") return null;
        return { visible: active.matches(":focus-visible"), line: getComputedStyle(active).outlineStyle };
      });
      if (state) return state;
    }
    return null;
  })();
  expect(mark).toEqual({ visible: true, line: "solid" });
});

test("edits every field type inline in rows and on board cards, with validation, cancel and calculated tooltips", async ({
  page,
  companyId,
}, testInfo) => {
  desktopOnly("Table cells edit in place on the desktop table; phone rows render no table cells");
  test.setTimeout(240000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const row = recordItem(page, "Lab one");
  const inPlace = row.locator("[data-in-place-editor]");
  const openInPlace = async (label: string) => {
    await row.hover();
    await row.getByRole("button", { name: `Edit ${label}`, exact: true }).click();
    await expect(inPlace).toBeVisible();
    const input = inPlace.locator("input, textarea").first();
    await expect(input).toBeFocused();
    return input;
  };
  const openEditor = async (label: string, header = true) => {
    await row.hover();
    await row.getByRole("button", { name: `Edit ${label}`, exact: true }).click();
    const editor = page.locator('[data-slot="popover-content"][data-state="open"]').last();
    await expect(editor).toBeVisible();
    if (header) await expect(editor).toContainText(label);
    return editor;
  };
  const enterValue = async (label: string, value: string, shown: string) => {
    const input = await openInPlace(label);
    await input.press("ControlOrMeta+a");
    await page.keyboard.type(value);
    await page.keyboard.press("Enter");
    await expect(inPlace).toHaveCount(0);
    await expect(row).toContainText(shown);
  };

  const textEdit = row.getByRole("button", { name: "Edit Text", exact: true });
  const idleShadow = await textEdit.evaluate((element) => getComputedStyle(element).boxShadow);
  const idleBackground = await textEdit.evaluate((element) => getComputedStyle(element).backgroundColor);
  await textEdit.hover();
  await expect.poll(() => textEdit.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(idleBackground);
  expect(await textEdit.evaluate((element) => getComputedStyle(element).boxShadow)).toBe(idleShadow);
  await expect(row.locator("[data-inline-edit]:not(:has([data-empty-target])) svg.lucide-pencil")).toHaveCount(0);
  await expect(row.locator("[data-read-only-field]")).toHaveCount(0);
  await openInPlace("Text");
  await expect(inPlace.locator("[data-inline-edit-hint]")).toHaveText("Enter saves · Shift+Enter adds a line");
  await page.keyboard.press("Escape");
  await expect(inPlace).toHaveCount(0);
  await enterValue("Text", "Inline text", "Inline text");
  await enterValue("Number", "12.5", "12.5");
  await enterValue("Money", "99.95", "€99.95");
  await expect(row).toContainText("25");
  await expect(row.locator("[data-calculated-field]")).toHaveCount(1);
  await expect(row.getByRole("button", { name: "Edit Double", exact: true })).toHaveCount(0);
  await row.locator("[data-calculated-field]").hover();
  await expect(page.getByRole("tooltip")).toContainText("Calculated: Number × 2");

  const tabbed = await openInPlace("Text");
  await tabbed.fill("Tabbed text");
  await page.keyboard.press("Tab");
  await expect(row).toContainText("Tabbed text");
  await expect(row.locator('[data-in-place-editor] input').first()).toBeFocused();
  await expect(inPlace).toHaveCount(1);
  await expect(row.locator("[data-in-place-editor]")).toHaveAttribute(
    "data-in-place-editor",
    (await readModel(page)).fields.find((field) => field.typeId === typeId && field.label === "Number")!.id,
  );
  await page.keyboard.press("Shift+Tab");
  await expect(row.locator("[data-in-place-editor]")).toHaveAttribute(
    "data-in-place-editor",
    (await readModel(page)).fields.find((field) => field.typeId === typeId && field.label === "Text")!.id,
  );
  await page.keyboard.press("Escape");
  await expect(inPlace).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Edit Text", exact: true })).toBeFocused();

  const websiteInput = await openInPlace("Website");
  await websiteInput.fill("ada at example");
  await websiteInput.press("Enter");
  await expect(inPlace).toBeVisible();
  await expect(websiteInput).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a valid URL.", { exact: false }).first()).toBeVisible();
  const websiteToasts = page.locator("[data-sonner-toast]").filter({ hasText: "valid URL" });
  await expect(websiteToasts.first()).toBeVisible();
  expect(await websiteToasts.count()).toBe(1);
  await websiteInput.fill("https://ada.example.test");
  await websiteInput.press("Enter");
  await expect(inPlace).toHaveCount(0);
  await expect(row).toContainText("ada.example.test");

  const cancelled = await openInPlace("Text");
  await cancelled.fill("Never saved");
  await page.keyboard.press("Escape");
  await expect(inPlace).toHaveCount(0);
  await expect(row).toContainText("Tabbed text");
  await expect(row).not.toContainText("Never saved");

  const long = "A longer note that wraps across several lines while it is edited in the table cell";
  const multiline = await openInPlace("Text");
  expect(await multiline.evaluate((element) => element.tagName)).toBe("TEXTAREA");
  await multiline.fill(long);
  await expect
    .poll(() => multiline.evaluate((element) => element.scrollHeight > element.clientHeight || element.clientHeight > 40))
    .toBe(true);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Second line");
  await expect(inPlace).toBeVisible();
  await expect(multiline).toHaveValue(`${long}\nSecond line`);
  await page.keyboard.press("Enter");
  await expect(inPlace).toHaveCount(0);
  const multilineValue = row.locator("[data-multiline-value]");
  await expect(multilineValue).toHaveText(`${long} …`);
  await multilineValue.hover();
  await expect(page.getByRole("tooltip")).toContainText("Second line");

  const done = row.getByRole("switch", { name: "Edit Done" });
  await done.press("Space");
  await expect(done).toHaveAttribute("data-state", "checked");
  await expect(done).toBeEnabled();
  await expect(done).toBeFocused();

  await row.getByRole("button", { name: "Edit Choice", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Beta" }).click();
  await expect(row).toContainText("Beta");

  const times = await row.locator("time").count();
  const date = await openEditor("Date");
  await expect(date.getByRole("grid").locator("button:focus")).toHaveCount(1);
  await date.getByRole("button", { name: "Today", exact: true }).click();
  await date.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('[data-slot="popover-content"][data-state="open"]')).toHaveCount(0);
  await expect(row.locator("time")).toHaveCount(times + 1);
  const dateEdit = row.getByRole("button", { name: "Edit Date", exact: true });
  await dateEdit.scrollIntoViewIfNeeded();
  await dateEdit.hover();
  const datePadding = await dateEdit.evaluate((element) => {
    const target = element.getBoundingClientRect();
    const value = element.querySelector("time")!.parentElement!.getBoundingClientRect();
    return { left: value.left - target.left, right: target.right - value.right };
  });
  expect(datePadding.left).toBeGreaterThanOrEqual(8);
  expect(datePadding.right).toBeGreaterThanOrEqual(8);
  await page.screenshot({ path: testInfo.outputPath("inline-date-hover.png"), animations: "disabled" });

  const contacts = await openEditor("Contacts", false);
  await contacts.getByRole("option").first().click();
  await expect(contacts).not.toBeVisible();
  await expect(row.locator('[data-slot="badge"], [data-slot="app-chip"]').first()).toBeVisible();

  const ownerEdit = row.getByRole("button", { name: "Edit Owner", exact: true });
  await ownerEdit.hover();
  await expect(ownerEdit.locator("[data-empty-target] svg.lucide-pencil")).toBeVisible();
  await expect(ownerEdit).toHaveText("");
  await expect(ownerEdit.locator('[data-slot="avatar"]')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("inline-empty-member-hover.png"), animations: "disabled" });
  const owner = await openEditor("Owner");
  const ownerLabels = owner.locator("label").filter({ hasText: "Owner" });
  await expect(ownerLabels).toHaveCount(1);
  await expect(ownerLabels).toHaveClass(/sr-only/);
  await owner.getByRole("option").first().click();
  await owner.getByRole("button", { name: "Save", exact: true }).click();
  await expect(owner).not.toBeVisible();
  await expect(row).not.toContainText("Member");

  const choice = (await readModel(page)).fields.find((field) => field.typeId === typeId && field.label === "Choice");
  if (!choice) throw new Error("The lab choice field is missing");
  await page.goto(companyPath(companyId, `/records/${typeId}?viewMode=card&groupBy=${choice.id}`));
  const card = page.locator("[data-item-id]").first();
  await expect(card).toBeVisible();
  await page.waitForLoadState("networkidle");
  const cardEditor = card.locator("[data-in-place-editor] input");
  await expect(async () => {
    if (!(await cardEditor.isVisible())) {
      await card.hover();
      await card.getByRole("button", { name: "Edit Number", exact: true }).click();
    }
    await expect(cardEditor).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
  await cardEditor.fill("40");
  await cardEditor.press("Enter");
  await expect(cardEditor).toHaveCount(0);
  await expect(card).toContainText("80");
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}\\?`));
  expect(errors).toEqual([]);
});

test("keeps what is typed into four cells of two rows with the keyboard while the first one is still being saved", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Tab moves between the cells of the desktop table; phone rows render no table cells");
  test.setTimeout(180000);
  const typeId = presetId(companyId, "service");
  const cells = [presetId(companyId, "service.name"), presetId(companyId, "service.amount")];
  for (const name of ["Setup", "Training"]) await createRecord(page, companyId, "service", { name });
  const others = recordColumns(typeId, await readModel(page)).filter(({ id }) => !cells.includes(id));
  await database.query(
    'INSERT INTO "P13n" (id,"companyId","userId","p13nId","columnOrder","hiddenColumns","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW())',
    [randomUUID(), companyId, workspace.userId, `records:${typeId}`, cells, others.map(({ id }) => id)],
  );
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const rows = page.locator("tbody [data-row-id]");
  await expect(rows).toHaveCount(2);
  const order = await rowIds(rows);

  const releaseSaves = await holdServerActions(page, serverActionIds(RECORD_ACTIONS, "mutateRecordAction"));
  await openFirstCell(rows);
  await typeOverCell(page, "Setup on site");
  await page.keyboard.press("Tab");
  await typeOverCell(page, "120");
  await page.keyboard.press("Tab");
  await typeOverCell(page, "Training on site");
  await page.keyboard.press("Tab");
  await typeOverCell(page, "340");
  await page.keyboard.press("Enter");
  releaseSaves();

  await expect
    .poll(() => storedValues(page, typeId, order, cells))
    .toEqual([
      ["Setup on site", "120"],
      ["Training on site", "340"],
    ]);
  await expect(rows.locator("[data-in-place-editor]")).toHaveCount(0);
  await expect(rows.filter({ hasText: "Setup on site" })).toContainText("120.00");
  await expect(rows.filter({ hasText: "Training on site" })).toContainText("340.00");
  expect(errors).toEqual([]);
});

test("shows every cell in full that Tab opens in a list wider and longer than its window", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Tab moves between the cells of the desktop table; phone rows render no table cells");
  test.setTimeout(180000);
  await page.setViewportSize({ width: 860, height: 480 });
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  await createLabItems(page, typeId, Array.from({ length: 11 }, (_, index) => `Lab item ${index + 1} with a name that widens the list`));
  await showColumns(database, { companyId, userId: workspace.userId }, page, typeId, ["Lab item", "Text", "Number", "Money", "Website"]);
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const rows = page.locator("tbody [data-row-id]");
  await expect(rows).toHaveCount(12);
  const overflow = await page.locator('[data-slot="table-container"]').evaluate((frame) => ({
    sideways: frame.scrollWidth > frame.clientWidth,
    down: frame.querySelector("tbody")!.getBoundingClientRect().bottom > window.innerHeight,
  }));
  expect(overflow).toEqual({ sideways: true, down: true });

  const cutCells = async (key: string, steps: number) => {
    const cut: string[] = [];
    for (let step = 1; step <= steps; step += 1) {
      await page.keyboard.press(key);
      const hidden = await page.evaluate(() => {
        const cell = document.activeElement?.closest("td");
        const frame = cell?.closest('[data-slot="table-container"]');
        const head = frame?.querySelector("thead");
        const actions = cell?.parentElement?.querySelector("td:last-child [data-item-actions-trigger]");
        if (!cell || !frame || !head) return "no cell has the keyboard";
        const place = document.activeElement!.getBoundingClientRect();
        const view = frame.getBoundingClientRect();
        // At the end of the list nothing is left to scroll, and the menu of the row lies over the last cell.
        const atTheEnd = frame.scrollLeft >= frame.scrollWidth - frame.clientWidth - 1;
        const right = actions && !atTheEnd ? actions.getBoundingClientRect().left : view.right;
        const sides = {
          left: place.left < view.left - 1,
          right: place.right > right + 1,
          top: place.top < head.getBoundingClientRect().bottom - 1,
          bottom: place.bottom > Math.min(view.bottom, window.innerHeight) + 1,
        };
        return Object.entries(sides).filter(([, isCut]) => isCut).map(([side]) => side).join(", ");
      });
      if (hidden) cut.push(`${key} ${step}: ${hidden}`);
    }
    return cut;
  };
  await openFirstCell(rows, "Lab item");
  expect(await cutCells("Tab", 45)).toEqual([]);
  expect(await cutCells("Shift+Tab", 45)).toEqual([]);
});

test("takes the letters typed on a cell with a window into the search of that window", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Tab moves between the cells of the desktop table; phone rows render no table cells");
  test.setTimeout(180000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  await showColumns(database, { companyId, userId: workspace.userId }, page, typeId, ["Text", "Contacts", "Money", "Choice"]);
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const row = page.locator("tbody [data-row-id]");
  await expect(row).toHaveCount(1);

  await row.getByRole("button", { name: "Edit Text", exact: true }).press("Enter");
  await expect(row.locator("[data-in-place-editor] textarea")).toBeFocused();
  await page.keyboard.type("First note");
  await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: "Edit Contacts", exact: true })).toBeFocused();
  // "c" alone opens the menu that creates something.
  await page.keyboard.type("contact");
  const search = page.locator('[data-slot="popover-content"][data-state="open"] input');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("contact");
  await page.getByRole("option", { name: "Lab contact", exact: true }).click();
  await expect(search).toHaveCount(0);
  await expect(row).toContainText("Lab contact");

  await row.getByRole("button", { name: "Edit Money", exact: true }).press("Enter");
  await expect(row.locator("[data-in-place-editor] input")).toBeFocused();
  await page.keyboard.type("12");
  await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: "Edit Choice", exact: true })).toBeFocused();
  await page.keyboard.type("be");
  await expect(page.getByRole("menuitemradio", { name: "Beta" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Beta");
  await expect(row.getByRole("button", { name: "Edit Choice", exact: true })).toBeFocused();
  await expect(row).toContainText("First note");
  await expect(row).toContainText("€12.00");
  expect(errors).toEqual([]);
});

test("asks which value to keep when somebody else changes a cell that is open", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Tab moves between the cells of the desktop table; phone rows render no table cells");
  test.setTimeout(180000);
  const typeId = presetId(companyId, "service");
  const nameId = presetId(companyId, "service.name");
  for (const name of ["Setup", "Training"]) await createRecord(page, companyId, "service", { name });
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await showColumns(database, { companyId, userId: workspace.userId }, page, typeId, ["Name"]);
  await page.reload();
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const rows = page.locator("tbody [data-row-id]");
  await expect(rows).toHaveCount(2);
  const order = await rowIds(rows);

  const releaseSaves = await holdServerActions(page, serverActionIds(RECORD_ACTIONS, "mutateRecordAction"));
  await openFirstCell(rows);
  await typeOverCell(page, "First service");
  await page.keyboard.press("Tab");
  const cell = rows.nth(1).locator("[data-in-place-editor]").locator("input, textarea").first();
  await expect(cell).toBeFocused();
  await typeOverCell(page, "My name");
  const model = await readModel(page);
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "update",
      ref: { typeId, recordId: order[1] },
      expectedVersion: 1,
      fields: [{ fieldId: nameId, value: { kind: "text", value: "Their name" } }],
    },
  });
  releaseSaves();
  await expect(rows.first().locator("[data-in-place-editor]")).toHaveCount(0);
  await expect(rows.first()).toContainText("First service");
  await page.waitForLoadState("networkidle");

  await page.keyboard.press("Enter");
  const question = page.getByRole("alertdialog", { name: "Name changed in the meantime", exact: true });
  await expect(question).toContainText("My name");
  await expect(question).toContainText("Their name");
  await question.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("My name");
  expect(await storedValues(page, typeId, order, [nameId])).toEqual([["First service"], ["Their name"]]);

  await page.keyboard.press("Enter");
  await question.getByRole("button", { name: "Keep my value", exact: true }).click();
  await expect
    .poll(() => storedValues(page, typeId, order, [nameId]))
    .toEqual([["First service"], ["My name"]]);
  await expect(rows.locator("[data-in-place-editor]")).toHaveCount(0);
  await expect(rows.nth(1).getByRole("button", { name: "Edit Name", exact: true })).toBeFocused();
  expect(errors).toEqual([]);
});

test("offers to delete a row right after its cell was changed, alone and as a selection, while the list is still read again", async ({
  page,
  companyId,
}) => {
  desktopOnly("Cells are edited in the desktop table; phone rows render no table cells");
  const typeId = presetId(companyId, "service");
  await createRecord(page, companyId, "service", { name: "Setup" });
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const question = page.getByRole("alertdialog");
  const reads = serverActionIds(RECORD_ACTIONS, "getRecordPresentationAction");
  const changeName = async (value: string) => {
    await openFirstCell(page.locator("tbody [data-row-id]"));
    await typeOverCell(page, value);
    const releaseList = await holdServerActions(page, reads);
    // The page reads the list again as soon as the change is saved.
    const listAskedFor = page.waitForRequest((request) => invokesServerAction(request, reads));
    await page.keyboard.press("Enter");
    await listAskedFor;
    return releaseList;
  };

  const releaseFirst = await changeName("Setup on site");
  await runRowAction(page, recordItem(page, "Setup"), "Setup", "Delete");
  releaseFirst();
  await expect(question).toContainText("Services: 1");
  await question.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(recordItem(page, "Setup on site")).toBeVisible();

  const releaseSecond = await changeName("Setup and training");
  await recordItem(page, "Setup on site").getByRole("checkbox").click();
  await page.locator("#mass-delete").click();
  releaseSecond();
  await question.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.locator("tbody [data-row-id]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("keeps what is typed into the list inside a record while the record around it is read again", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("Tab moves between the cells of the desktop table; phone rows render no table cells");
  test.setTimeout(180000);
  const typeId = presetId(companyId, "lineItem");
  const cells = [presetId(companyId, "lineItem.name"), presetId(companyId, "lineItem.quantity")];
  const deal = await createRecord(page, companyId, "deal", { name: "Two lines" });
  for (const name of ["Setup", "Training"]) {
    await createRecord(
      page,
      companyId,
      "lineItem",
      { name },
      { links: [{ relationId: presetId(companyId, "lineItem.deal"), direction: "outgoing", record: deal }] },
    );
  }
  await database.query(
    'INSERT INTO "P13n" (id,"companyId","userId","p13nId",settings,"updatedAt","columnOrder","hiddenColumns") VALUES ($1,$2,$3,$4,$5,NOW(),ARRAY[]::text[],ARRAY[]::text[])',
    [
      randomUUID(),
      companyId,
      workspace.userId,
      `sublist-columns:${typeId}`,
      JSON.stringify({ columns: cells, version: 2 }),
    ],
  );
  await page.goto(companyPath(companyId, `/records/${deal.typeId}/${deal.recordId}`));
  const main = page.getByRole("main");
  await page.waitForLoadState("networkidle");
  const overview = main.getByRole("tab", { name: "Overview", exact: true });
  if (await overview.isVisible()) await overview.click();
  const lines = main.getByRole("region", { name: "Line items", exact: true });
  await expect(lines.getByRole("columnheader", { name: /Quantity/ })).toBeVisible();
  await expect(lines.getByRole("columnheader", { name: /Pricing/ })).toHaveCount(0);
  const errors = collectPageErrors(page);
  const rows = lines.locator("tbody [data-row-id]");
  await expect(rows).toHaveCount(2);
  const order = await rowIds(rows);

  // The page reads its record once more by itself. Only the second read, for the list inside it, locks the record.
  const reads = serverActionIds(RECORD_ACTIONS, "getRecordEditorAction");
  const isRead = (request: Request) => invokesServerAction(request, reads);
  const releaseSaves = await holdServerActions(page, serverActionIds(RECORD_ACTIONS, "mutateRecordAction"));
  const releaseReads = await holdServerActions(page, reads, { from: 2 });
  await openFirstCell(rows);
  await typeOverCell(page, "Setup on site");
  await page.keyboard.press("Tab");
  await typeOverCell(page, "12");
  const lockingRead = page.waitForRequest(isRead).then(() => page.waitForRequest(isRead));
  releaseSaves();
  await lockingRead;
  await page.keyboard.press("Tab");
  await typeOverCell(page, "Training on site");
  await page.keyboard.press("Tab");
  await typeOverCell(page, "34");
  releaseReads();
  await page.keyboard.press("Enter");

  await expect
    .poll(() => storedValues(page, typeId, order, cells))
    .toEqual([
      ["Setup on site", "12"],
      ["Training on site", "34"],
    ]);
  await expect(rows.locator("[data-in-place-editor]")).toHaveCount(0);
  await expect(rows.filter({ hasText: "Setup on site" })).toContainText("12");
  await expect(rows.filter({ hasText: "Training on site" })).toContainText("34");
  expect(errors).toEqual([]);
});

test("keeps the name typed for the next line while the first line of the list inside a record arrives", async ({
  page,
  companyId,
}) => {
  const deal = await createRecord(page, companyId, "deal", { name: "No lines yet" });
  await page.goto(companyPath(companyId, `/records/${deal.typeId}/${deal.recordId}`));
  const main = page.getByRole("main");
  await page.waitForLoadState("networkidle");
  const overview = main.getByRole("tab", { name: "Overview", exact: true });
  if (await overview.isVisible()) await overview.click();
  const lines = main.getByRole("region", { name: "Line items", exact: true });
  const add = lines.getByRole("button", { name: "Add Line item", exact: true });
  const errors = collectPageErrors(page);

  const releaseSaves = await holdServerActions(page, serverActionIds(RECORD_ACTIONS, "mutateRecordAction"));
  await add.click();
  await page.keyboard.type("Setup");
  await page.keyboard.press("Enter");
  await add.click();
  await page.keyboard.type("Train");
  releaseSaves();
  await expect(recordItem(page, "Setup")).toBeVisible();
  await page.keyboard.type("ing");
  await page.keyboard.press("Enter");

  await expect(recordItem(page, "Training")).toBeVisible();
  expect(errors).toEqual([]);
});

test("board cards show one chip row with icons, hide empty and grouped values and add empty fields", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const labField = (label: string) => {
    const found = model.fields.find((field) => field.typeId === typeId && field.label === label);
    if (!found) throw new Error(`The lab field ${label} is missing`);
    return found;
  };
  const type = model.types.find((candidate) => candidate.id === typeId)!;
  const choice = labField("Choice");
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [
        { fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab card" } },
        { fieldId: labField("Number").id, value: { kind: "decimal", value: "2", currency: null } },
        { fieldId: labField("Money").id, value: { kind: "decimal", value: "342000", currency: "EUR" } },
        { fieldId: choice.id, value: { kind: "select", value: choice.options[0].id } },
      ],
    },
  });
  await page.goto(companyPath(companyId, `/records/${typeId}?viewMode=card&groupBy=${choice.id}`));
  const errors = collectPageErrors(page);
  const card = page.locator("[data-item-id]").filter({ hasText: "Lab card" });
  await expect(card).toBeVisible();
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const chip = (label: string) => card.locator(`[data-chip-column="${labField(label).id}"]`);

  await expect(card.locator("[data-chip-row]")).toBeVisible();
  await expect(chip("Money")).toHaveText("€342,000.00");
  await expect(chip("Number")).toContainText("Number");
  await expect(chip("Double")).toContainText("Double");
  await expect(chip("Choice")).toHaveCount(0);
  for (const empty of ["Text", "Date", "Owner", "Website"]) await expect(chip(empty)).toHaveCount(0);
  await expect(card).not.toContainText("Money");

  await chip("Money").hover();
  await expect(page.getByRole("tooltip", { name: "Money", exact: true })).toBeVisible();
  await chip("Double").hover();
  await expect(page.getByRole("tooltip", { name: "Calculated: Number × 2", exact: true })).toBeVisible();

  const editor = page
    .locator('[data-slot="popover-content"][data-state="open"], [data-slot="drawer-content"][data-state="open"]')
    .last();
  await chip("Money").getByRole("button", { name: "Edit Money", exact: true }).click();
  const moneyInput = chip("Money").locator("[data-in-place-editor] input");
  await expect(moneyInput).toHaveValue(/342,?000/);
  await moneyInput.press("Escape");
  await expect(moneyInput).toHaveCount(0);
  await expect(chip("Money")).toHaveText("€342,000.00");
  await expect(page.locator(`[data-group-key="value:${choice.options[0].id}"]`).locator(card)).toBeVisible();

  await card.hover();
  const add = card.getByRole("button", { name: "Add property", exact: true });
  await expect(add).toBeVisible();
  await add.click();
  await expect(page.getByRole("menuitem")).toHaveText(["Text", "Date", "Owner", "Done", "Website", "Websites", "Contacts"]);
  await page.getByRole("menuitem", { name: "Text", exact: true }).click();
  await expect(editor).toContainText("Text");
  const cardText = editor.locator("textarea");
  await cardText.fill("Card");
  await cardText.press("Shift+Enter");
  await expect(editor).toBeVisible();
  await cardText.fill("Card text");
  await cardText.press("Enter");
  await expect(editor).toHaveCount(0);
  await expect(chip("Text")).toHaveText("Card text");
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}\\?`));
  expect(errors).toEqual([]);
});

test("rows keep the row click on calculated values, toggle in selection mode and edit multi-value links from blank space", async ({
  page,
  companyId,
}) => {
  desktopOnly("Row selection and in-place cell editing belong to the desktop table; phone rows have neither");
  test.setTimeout(180000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const type = model.types.find((candidate) => candidate.id === typeId)!;
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: { action: "create", typeId, fields: [{ fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab two" } }] },
  });
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const errors = collectPageErrors(page);
  const row = (name: string) => recordItem(page, name);
  const selectAll = page.getByRole("checkbox", { name: "Select all rows", exact: true });

  await row("Lab one").getByRole("checkbox").click();
  await expect(selectAll).toHaveAttribute("data-state", "indeterminate");
  await row("Lab two").getByRole("button", { name: "Edit Text", exact: true }).click();
  await expect(page.locator("[data-in-place-editor]")).toHaveCount(0);
  await expect(row("Lab two").getByRole("checkbox")).toHaveAttribute("data-state", "checked");
  await expect(selectAll).toHaveAttribute("data-state", "checked");
  await row("Lab two").getByRole("button", { name: "Edit Choice", exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(row("Lab two").getByRole("checkbox")).toHaveAttribute("data-state", "unchecked");
  await row("Lab one").getByRole("checkbox").click();
  await expect(selectAll).toHaveAttribute("data-state", "unchecked");

  await row("Lab one").hover();
  await row("Lab one").getByRole("button", { name: "Edit Websites", exact: true }).click();
  const editor = page.locator('[data-slot="popover-content"][data-state="open"]');
  await editor.locator("textarea").fill("https://first.example.test\nhttps://second.example.test");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const space = row("Lab one").locator("[data-inline-edit-space]").filter({ hasText: "first.example.test" });
  await space.scrollIntoViewIfNeeded();
  const box = await space.boundingBox();
  if (!box) throw new Error("The websites cell is not rendered");
  await page.mouse.click(box.x + 4, box.y + box.height / 2);
  await expect(editor.locator("textarea")).toHaveValue("https://first.example.test\nhttps://second.example.test");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}(\\?|$)`));

  await row("Lab one").getByRole("button", { name: "Edit Number", exact: true }).click();
  await row("Lab one").locator("[data-in-place-editor] input").fill("3");
  await row("Lab one").locator("[data-in-place-editor] input").press("Enter");
  await expect(row("Lab one").locator("[data-calculated-field]")).toHaveText("6");
  await row("Lab one").locator("[data-calculated-field]").click();
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}(\\?|$)`));
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("grouped tables show a quiet group band that adds into the group and hide the grouped column", async ({
  page,
  companyId,
}) => {
  desktopOnly("The group band with Add and the hidden grouped column belong to the desktop table");
  test.setTimeout(180000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const type = model.types.find((candidate) => candidate.id === typeId)!;
  const choice = model.fields.find((field) => field.typeId === typeId && field.label === "Choice")!;
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [
        { fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab grouped" } },
        { fieldId: choice.id, value: { kind: "select", value: choice.options[0].id } },
      ],
    },
  });
  await page.goto(companyPath(companyId, `/records/${typeId}?viewMode=table&groupBy=${choice.id}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  const band = page.locator('[data-slot="group-header-row"]').filter({ hasText: choice.options[0].label });
  await expect(band).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Choice", exact: false })).toHaveCount(0);
  await expect(page.locator('td[data-align="end"]').first()).toBeVisible();
  await band.getByRole("button", { name: `Add to ${choice.options[0].label}`, exact: true }).click();
  const drawer = recordWindow(page);
  await expect(drawer.getByRole("combobox", { name: "Choice", exact: true })).toContainText(choice.options[0].label);
  await drawer.getByRole("textbox", { name: "Lab item", exact: false }).fill("Added in group");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await expect(band).toContainText("2");
});

test("phone rows show the title and the card chip row instead of table columns", async ({ page, companyId }) => {
  test.setTimeout(180000);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const type = model.types.find((candidate) => candidate.id === typeId)!;
  const money = model.fields.find((field) => field.typeId === typeId && field.label === "Money")!;
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [
        { fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab phone" } },
        { fieldId: money.id, value: { kind: "decimal", value: "342000", currency: "EUR" } },
      ],
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(page.locator("#records-add")).toBeEnabled();
  const rows = page.locator("[data-phone-rows]");
  await expect(rows).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveCount(0);
  const item = rows.locator("[data-row-id]").filter({ hasText: "Lab phone" });
  await expect(item.locator(`[data-chip-column="${money.id}"]`)).toHaveText("€342,000.00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await item.getByRole("link", { name: "Lab phone", exact: true }).click({ position: { x: 2, y: 2 } });
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}(\\?|$)`));
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("board columns keep a one-line header, one fixed width and collapse into strips", async ({
  page,
  companyId,
}, testInfo) => {
  await page.setViewportSize({ width: 720, height: 900 });
  const typeId = presetId(companyId, "deal");
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  const model = await readModel(page);
  const deal = model.types.find((type) => type.id === typeId);
  if (!deal) throw new Error("The deal list is missing");
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [{ fieldId: deal.primaryFieldId, value: { kind: "text", value: "Lane width deal" } }],
    },
  });
  await page.reload();
  await expect(page.locator("#records-add")).toBeEnabled();
  await chooseTopBarAction(page, "Appearance");
  await page.locator("#records-layout-board").click();
  await page.getByRole("combobox", { name: "Group by", exact: true }).click();
  await page.getByRole("option", { name: "Stage", exact: true }).click();
  if (testInfo.project.name === "mobile") await page.locator('[data-slot="drawer-close"]').click();
  else await page.keyboard.press("Escape");
  const lanes = page.locator("[data-group-key]:not([data-kanban-strip])");
  const lane = lanes.first();
  await expect(lane).toBeVisible();
  const header = lane.locator("div").first();
  expect((await header.boundingBox())!.height).toBeLessThan(44);
  await expect(page.locator('[data-slot="column-resize-handle"]')).toHaveCount(0);
  const widths = await lanes.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().width),
  );
  expect(new Set(widths).size).toBe(1);

  const groupKey = await lane.getAttribute("data-group-key");
  const laneCount = await lanes.count();
  await lane.hover();
  await openItemMenu(page, header.getByRole("button", { name: /^More actions for / }));
  await page.getByRole("menuitem", { name: "Collapse column", exact: true }).click();
  const strip = page.locator(`[data-kanban-strip][data-group-key="${groupKey}"]`);
  await expect(strip).toBeVisible();
  await expect(lanes).toHaveCount(laneCount - 1);
  expect((await strip.boundingBox())!.width).toBeLessThan(48);
  await strip.click();
  await expect(strip).toHaveCount(0);
  await expect(lanes).toHaveCount(laneCount);
});


test("edits built-in assignees across table, card, phone and pinned detail controls", async ({
  page,
  companyId,
  database,
  workspace,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(pagePath(page, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const choice = model.fields.find((field) => field.typeId === typeId && field.label === "Choice");
  if (!choice) throw new Error("The lab choice field is missing");
  const colleagueId = randomUUID();
  await database.query(
    'INSERT INTO "User" (id,"companyId","roleId",email,"firstName","lastName",status,"agreeToTerms","onboardingWizardCompletedAt","displayLanguage","formattingLocale","updatedAt") SELECT $1,"companyId","roleId",$2,\'Assigned\',\'Colleague\',\'active\',true,NOW(),\'en\',\'en\',NOW() FROM "User" WHERE "companyId"=$3 AND id=$4',
    [colleagueId, `assigned-${colleagueId}@example.test`, companyId, workspace.userId],
  );
  const { rows } = await database.query<{ id: string }>(
    'SELECT id FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2',
    [companyId, typeId],
  );
  const recordId = rows[0].id;
  const assignedIds = async () =>
    (
      await database.query<{ userId: string }>(
        'SELECT "userId" FROM "RecordAssignment" WHERE "companyId"=$1 AND "typeId"=$2 AND "recordId"=$3 ORDER BY "userId"',
        [companyId, typeId, recordId],
      )
    ).rows.map((row) => row.userId);
  const errors = collectPageErrors(page);
  for (const [mode, width] of [["row", 1280], ["card", 1280], ["row", 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(pagePath(page, `/records/${typeId}?viewMode=${mode}${mode === "card" ? `&groupBy=${choice.id}` : ""}`));
    await chooseTopBarAction(page, "Appearance");
    await page.getByRole("checkbox", { name: "Assigned to", exact: true }).check();
    if (width < 768) await page.locator('[data-slot="drawer-close"]').click();
    else await page.keyboard.press("Escape");
    const item = page.locator(`[data-row-id="${recordId}"], [data-item-id="${recordId}"]`).first();
    const trigger = item.getByRole("button", { name: "Edit Assigned to", exact: true });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const editor = page.getByRole("dialog", { name: "Assigned to", exact: true });
    await expect(editor).toBeVisible();
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByRole("option").filter({ hasText: "Assigned Colleague" }).click();
    await expect(editor.getByRole("option").filter({ hasText: "Browser Administrator" })).toBeVisible();
    await expect(editor).toBeVisible();
    const before = await assignedIds();
    expect(before).toContain(workspace.userId);
    expect(before).not.toContain(colleagueId);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect.poll(assignedIds).toEqual([workspace.userId, colleagueId].sort());
    await expect(trigger).toContainText("Assigned Colleague");
    expect(new URL(page.url()).pathname).toBe(pagePath(page, `/records/${typeId}`));
    await trigger.click();
    await editor.getByRole("option").filter({ hasText: "Assigned Colleague" }).click();
    if (mode === "row" && width === 1280) {
      await editor.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Discard", exact: true }).click();
      await expect(editor).not.toBeVisible();
      await expect.poll(assignedIds).toEqual([workspace.userId, colleagueId].sort());
      await trigger.click();
      await editor.getByRole("option").filter({ hasText: "Assigned Colleague" }).click();
    }
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect.poll(assignedIds).toEqual([workspace.userId]);
    if (mode === "card") {
      await trigger.click();
      await editor.getByRole("option").filter({ hasText: "Browser Administrator" }).click();
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await expect(editor).not.toBeVisible();
      await expect.poll(assignedIds).toEqual([]);
      await expect(trigger).toHaveCount(0);
      await item.hover();
      await item.getByRole("button", { name: "Add property", exact: true }).click();
      await page.getByRole("menuitem", { name: "Assigned to", exact: true }).click();
      const emptyEditor = page.getByRole("dialog").filter({ has: page.locator("[data-inline-autocomplete]") });
      await emptyEditor.getByRole("option").filter({ hasText: "Browser Administrator" }).click();
      await page.keyboard.press("Escape");
      const discard = page.getByRole("alertdialog");
      await expect(discard).toBeVisible();
      await discard.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(emptyEditor).toBeVisible();
      await expect(emptyEditor.getByRole("option").filter({ hasText: "Browser Administrator" }).locator(".lucide-check")).toHaveCount(1);
      await emptyEditor.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(assignedIds).toEqual([workspace.userId]);
      await expect(trigger).toContainText("Browser Administrator");
    }
  }
  await page.goto(publicPath("/dashboard"));
  await openSidebar(page);
  await page.locator(`[id="nav-records:${typeId}"]`).click();
  await expect(page).toHaveURL(anyWorkspaceUrlPattern(`/records/${typeId}(\\?|$)`));
  await chooseTopBarAction(page, "Appearance");
  await page.getByRole("checkbox", { name: "Assigned to", exact: true }).check();
  await page.locator('[data-slot="drawer-close"]').click();
  const conflictItem = page.locator(`[data-row-id="${recordId}"], [data-item-id="${recordId}"]`).first();
  await conflictItem.getByRole("button", { name: "Edit Assigned to", exact: true }).click();
  const conflictEditor = page.getByRole("dialog", { name: "Assigned to", exact: true });
  await conflictEditor.getByRole("option").filter({ hasText: "Assigned Colleague" }).click();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.evaluate(() => history.back());
  const navigationDiscard = page.getByRole("alertdialog");
  await expect(navigationDiscard).toBeVisible();
  await navigationDiscard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(conflictEditor).toBeVisible();
  const remoteAssign = async (assignedUserIds: string[]) => {
    const { rows: current } = await database.query<{ version: number }>(
      'SELECT version FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 AND id=$3',
      [companyId, typeId, recordId],
    );
    await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: model.revision, idempotencyKey: randomUUID(),
      mutation: { action: "update", ref: { typeId, recordId }, expectedVersion: current[0].version, fields: [], assignedUserIds },
    });
  };
  await remoteAssign([colleagueId]);
  await conflictEditor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "This record changed. Refresh before saving again." }).first()).toBeVisible();
  await expect(conflictItem.locator('[data-inline-edit="system:assignedTo"]')).not.toContainText("Browser Administrator");
  await expect(conflictEditor).toBeVisible();
  await expect(conflictEditor.getByRole("option").filter({ hasText: "Browser Administrator" }).locator(".lucide-check")).toHaveCount(1);
  await expect(conflictEditor.getByRole("option").filter({ hasText: "Assigned Colleague" }).locator(".lucide-check")).toHaveCount(1);
  await expect(conflictEditor).not.toContainText("Selection unavailable");
  expect(await assignedIds()).toEqual([colleagueId]);
  await conflictEditor.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard", exact: true }).click();
  await remoteAssign([workspace.userId]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(pagePath(page, `/records/${typeId}`));
  await openRecordDetails(page, "Lab one");
  const drawer = recordWindow(page);
  await drawer.getByRole("button", { name: "Pin or unpin fields", exact: true }).click();
  const pin = page.getByRole("menuitemcheckbox", { name: "Assigned to", exact: true });
  if ((await pin.getAttribute("aria-checked")) !== "true") await pin.click();
  await page.keyboard.press("Escape");
  const pinned = drawer.locator("[data-record-chip-row]").getByRole("group", { name: "Assigned to", exact: true });
  await pinned.getByRole("button").first().click();
  await page.locator('[data-slot="popover-content"][data-state="open"]').getByRole("option").filter({ hasText: "Assigned Colleague" }).click();
  await expect(drawer.locator('[data-slot="unsaved-changes-bar"]')).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-slot="popover-content"][data-state="open"]')).toHaveCount(0);
  await expect(drawer).toBeVisible();
  expect(await assignedIds()).toEqual([workspace.userId]);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(assignedIds).toEqual([workspace.userId, colleagueId].sort());
  await page.reload();
  expect(await assignedIds()).toEqual([workspace.userId, colleagueId].sort());
  expect(errors).toEqual([]);
});

test("edits formatted notes inline with the shared editor in rows, cards and phone rows", async ({ page, companyId, database }, testInfo) => {
  test.setTimeout(240000);
  // Linux WebKit leaves the iPhone descriptor's platform on the host.
  // Keep device detection consistent before the editor builds its keymap.
  await page.addInitScript(() => {
    if (/iPhone/.test(navigator.userAgent))
      Object.defineProperty(navigator, "platform", { get: () => "iPhone" });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(pagePath(page, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const notesId = randomUUID();
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision, idempotencyKey: randomUUID(),
    operations: [{ operation: "putField", field: {
      id: notesId, typeId, label: "Notes", valueType: "richText", position: 12,
      required: false, archived: false, options: [], behavior: { kind: "input" },
    } }],
  });
  const choice = model.fields.find((field) => field.typeId === typeId && field.label === "Choice")!;
  const notesValue = async () => JSON.stringify((await database.query(
    'SELECT "jsonValue" FROM "RecordValue" WHERE "companyId"=$1 AND "typeId"=$2 AND "fieldId"=$3',
    [companyId, typeId, notesId],
  )).rows);
  const errors = collectPageErrors(page);
  const selectAll = await page.evaluate(() =>
    /Mac|iP(hone|[oa]d)/.test(navigator.platform) ? "Meta+a" : "Control+a",
  );
  const replaceNotes = async (textbox: Locator, value: string) => {
    await expect(textbox).toBeFocused();
    await textbox.press(selectAll);
    await textbox.press("Backspace");
    if (value) await textbox.pressSequentially(value);
    await expect(textbox).toHaveText(value);
  };
  let saved = "";
  for (const [mode, width] of [["row", 1280], ["card", 1280], ["row", 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(pagePath(page, `/records/${typeId}?viewMode=${mode}${mode === "card" ? `&groupBy=${choice.id}` : ""}`));
    await chooseTopBarAction(page, "Appearance");
    await page.getByRole("checkbox", { name: "Notes", exact: true }).check();
    if (width < 768) await page.locator('[data-slot="drawer-close"]').click();
    else await page.keyboard.press("Escape");
    // A click while the closing Appearance overlay is still mounted is swallowed; wait until it is gone.
    await expect(page.getByRole("heading", { name: "Appearance", exact: true, includeHidden: true })).toHaveCount(0);
    const item = page.locator("[data-row-id], [data-item-id]").filter({ hasText: "Lab one" }).first();
    await expect(item).toBeVisible();
    const noteTrigger = item.getByRole("button", { name: "Edit Notes", exact: true });
    await expect(noteTrigger).not.toHaveText("Edit");
    await noteTrigger.click();
    const editor = page.getByRole("dialog", { name: "Notes", exact: true });
    await expect(editor.locator("[data-formatted-text-field]")).toBeVisible();
    if (width >= 768) expect((await editor.boundingBox())?.width).toBeGreaterThan(500);
    await expect(editor.getByRole("textbox", { name: "Notes", exact: true })).toBeVisible();
    const text = editor.getByRole("textbox", { name: "Notes", exact: true });
    const draft = `Formatted notes ${mode} ${width}${mode === "card" ? ` ${"Unbroken".repeat(12)}` : ""}`;
    await replaceNotes(text, draft);
    await expect.poll(notesValue).not.toContain(draft);
    if (mode === "card") {
      await editor.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Discard", exact: true }).click();
      await expect(editor).not.toBeVisible();
      expect(await notesValue()).toContain(saved);
      await item.getByRole("button", { name: "Edit Notes", exact: true }).click();
      await expect(editor.getByRole("textbox", { name: "Notes", exact: true })).toBeVisible();
      await replaceNotes(text, draft);
    }
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect.poll(notesValue).toContain(draft);
    saved = draft;
    await expect(item).toContainText(saved);
    expect(new URL(page.url()).pathname).toBe(pagePath(page, `/records/${typeId}`));
    await page.reload();
    await expect(item).toContainText(saved);
    if (mode === "card") {
      const cardBounds = await item.boundingBox();
      const valueBounds = await noteTrigger.boundingBox();
      expect(cardBounds).not.toBeNull();
      expect(valueBounds).not.toBeNull();
      expect(valueBounds!.width).toBeLessThanOrEqual(cardBounds!.width);
    }
    await page.screenshot({ path: testInfo.outputPath(`inline-notes-${mode}-${width}.png`), animations: "disabled" });
  }
  const phoneItem = page.locator("[data-row-id], [data-item-id]").filter({ hasText: "Lab one" }).first();
  await phoneItem.getByRole("button", { name: "Edit Notes", exact: true }).click();
  const notesEditor = page.getByRole("dialog", { name: "Notes", exact: true });
  const clearedNotes = notesEditor.getByRole("textbox", { name: "Notes", exact: true });
  await replaceNotes(clearedNotes, "");
  await expect(notesEditor.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await notesEditor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notesEditor).not.toBeVisible();
  await expect(phoneItem.getByRole("button", { name: "Edit Notes", exact: true })).toHaveCount(0);
  await phoneItem.getByRole("button", { name: "Add property", exact: true }).click();
  await page.getByRole("menuitem", { name: "Notes", exact: true }).click();
  const emptyNotes = page.getByRole("dialog").filter({ has: page.locator("[data-formatted-text-field]") });
  await replaceNotes(emptyNotes.getByRole("textbox", { name: "Notes", exact: true }), "Notes added from the existing property menu");
  await emptyNotes.getByRole("button", { name: "Save", exact: true }).click();
  await expect(emptyNotes).not.toBeVisible();
  await expect.poll(notesValue).toContain("Notes added from the existing property menu");
  expect(errors).toEqual([]);
});

test("short chips stay readable and long chips truncate across table, card and phone widths", async ({
  page,
  companyId,
  database,
}, testInfo) => {
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  const typeId = await createLabList(page, presetId(companyId, "contact"));
  const model = await readModel(page);
  const choice = model.fields.find((field) => field.typeId === typeId && field.label === "Choice");
  const text = model.fields.find((field) => field.typeId === typeId && field.label === "Text");
  const date = model.fields.find((field) => field.typeId === typeId && field.label === "Date");
  const type = model.types.find((type) => type.id === typeId);
  if (!choice || !text || !date || !type) throw new Error("The lab fields are missing");
  const { publishedSummary, ...choiceDefinition } = choice;
  expect(publishedSummary).toBe(false);
  const groupId = randomUUID();
  const longLabel = "Priority requiring a thorough conversation with the customer and the delivery team";
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          ...choiceDefinition,
          options: choice.options.map((option) => ({
            ...option,
            label: option.id === "alpha" ? longLabel : "Internal",
          })),
        },
      },
      {
        operation: "putField",
        field: {
          id: groupId,
          typeId,
          label: "Board group",
          valueType: "select",
          position: 13,
          required: false,
          archived: false,
          options: [{ id: "group", label: "Group", color: null, attributes: [] }],
          behavior: { kind: "input" },
        },
      },
    ],
  });
  const record = (
    await database.query('SELECT id,version FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2', [companyId, typeId])
  ).rows[0];
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: (await readModel(page)).revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "update",
      ref: { typeId, recordId: record.id },
      expectedVersion: record.version,
      fields: [
        { fieldId: choice.id, value: { kind: "select", value: "alpha" } },
        { fieldId: text.id, value: { kind: "text", value: longLabel } },
        { fieldId: groupId, value: { kind: "select", value: "group" } },
      ],
    },
  });
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: (await readModel(page)).revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [
        { fieldId: type.primaryFieldId, value: { kind: "text", value: "Lab short chips" } },
        { fieldId: choice.id, value: { kind: "select", value: "beta" } },
        { fieldId: text.id, value: { kind: "text", value: "Short text" } },
        { fieldId: date.id, value: { kind: "date", value: "2026-10-27" } },
        { fieldId: groupId, value: { kind: "select", value: "group" } },
      ],
    },
  });
  const errors = collectPageErrors(page);
  for (const mode of ["row", "card"]) {
    for (const width of [390, 820, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(companyPath(companyId, `/records/${typeId}?viewMode=${mode}${mode === "card" ? `&groupBy=${groupId}` : ""}`));
      const shortRecord = page.locator("[data-row-id], [data-item-id]").filter({ hasText: "Lab short chips" }).first();
      for (const label of ["Choice", "Text", "Date"]) {
        const short = shortRecord.getByRole("button", { name: `Edit ${label}`, exact: true });
        await expect(short).toBeVisible();
        if (label === "Date") await expect(short.locator("time")).toHaveText(/2026/);
        const clipped = await short.evaluate((element) =>
          [...element.querySelectorAll(".truncate")].some(
            (label) => label.clientWidth > 0 && label.scrollWidth > label.clientWidth + 1,
          ),
        );
        expect(clipped, `${label} should fit without truncation at ${mode}/${width}`).toBe(false);
      }
      const target = page.locator(`[data-inline-edit="${choice.id}"]:visible`).filter({ hasText: longLabel }).first();
      if (mode === "row" && width >= 820) {
        const resize = page.getByRole("button", { name: "Resize Choice column", exact: true });
        await resize.press("Home");
        for (let step = 0; step < 3; step++) await resize.press("Shift+ArrowRight");
        await expect
          .poll(async () => resize.evaluate((element) => element.closest("th")!.getBoundingClientRect().width))
          .toBe(170);
      }
      const chip = target.locator('[data-slot="badge"]:visible').filter({ hasText: longLabel }).first();
      await expect(chip).toBeVisible();
      await expect.poll(async () => (await chip.boundingBox())?.width ?? 0).toBeGreaterThan(0);
      const bounds = await chip.evaluate((element) => {
        const chip = element.getBoundingClientRect();
        const parent = element.closest("td, [data-chip-column]")?.getBoundingClientRect();
        const target = element.closest("[data-edit-target]")?.getBoundingClientRect();
        const truncated = [...element.querySelectorAll(".truncate")].some(
          (label) =>
            label.clientWidth > 0 &&
            label.scrollWidth > label.clientWidth &&
            getComputedStyle(label).textOverflow === "ellipsis",
        );
        return {
          left: chip.left,
          right: chip.right,
          parentLeft: parent?.left,
          parentRight: parent?.right,
          padding: target ? target.height - chip.height : 0,
          inChipRow: Boolean(element.closest("[data-chip-row]")),
          fillsCard: element.closest("[data-chip-column]") ? Math.abs(chip.width - (parent?.width ?? 0)) < 1 : true,
          truncated,
        };
      });
      expect(bounds.parentRight).toBeDefined();
      expect(bounds.left).toBeGreaterThanOrEqual((bounds.parentLeft ?? 0) - 1);
      expect(bounds.right).toBeLessThanOrEqual((bounds.parentRight ?? 0) + 1);
      expect(bounds.inChipRow).toBe(mode === "card" || width < 768);
      if (bounds.inChipRow) expect(bounds.padding).toBe(0);
      else expect(bounds.padding).toBeGreaterThanOrEqual(7);
      expect(bounds.fillsCard).toBe(true);
      expect(bounds.truncated).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`chips-${mode}-${width}.png`), animations: "disabled" });
      if (mode === "row" && width >= 820) {
        const cell = page
          .locator("tbody td")
          .filter({ has: page.getByRole("button", { name: "Edit Text", exact: true }) })
          .filter({ hasText: longLabel });
        const edit = cell.getByRole("button", { name: "Edit Text", exact: true });
        const cellBox = await cell.boundingBox();
        const editBox = await edit.boundingBox();
        if (!cellBox || !editBox) throw new Error("The editable cell is missing");
        expect(editBox.width).toBeLessThan(cellBox.width);
        await cell.click({ position: { x: cellBox.width - 4, y: cellBox.height / 2 } });
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).not.toBeVisible();
      }
    }
  }
  expect(errors).toEqual([]);
});
