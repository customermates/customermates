import type { Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";
import { extractText } from "unpdf";

import { DEFAULT_DATA_VIEW_PAGE_SIZE } from "../../core/data-view/data-view-state.schema";
import { presetId } from "../../features/records/crm-preset";
import { RecordModelSchema } from "../../features/records/record-model.schema";
import { createRecord, postOk, readModel } from "./api";
import { companyPath } from "./app-paths";
import { cloudOnly, expect, test } from "./fixtures";
import { openRecordDetails, recordItem, recordWindow } from "./record-rows";

test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium writes the sheets of a printed page to a file");

const NAME = `Printed deal ${"with a name that is longer than one line of a sheet ".repeat(4)}to its last word`;
const OTHER = "Deal of the list behind the drawer";
const numbered = (kind: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${kind}${String(index + 1).padStart(3, "0")}`);
const NOTES = numbered("note", 90);
const REMARKS = numbered("remark", 60);
const LINES = numbered("line", DEFAULT_DATA_VIEW_PAGE_SIZE + 3);
const CUSTOMER = "Customer of the printed deal";

async function createPrintedDeal(page: Page, database: Client, companyId: string) {
  const id = (key: string) => presetId(companyId, key);
  const remarksId = randomUUID();
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: (await readModel(database, companyId)).revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          id: remarksId,
          typeId: id("deal"),
          label: "Remarks",
          valueType: "text",
          required: false,
          behavior: { kind: "input" },
          options: [],
          position: 99,
        },
      },
    ],
  });
  const { revision } = await readModel(database, companyId);
  const create = async (list: string, fields: unknown[], links: unknown[] = []) => {
    const created = await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      mutation: { action: "create", typeId: id(list), fields, links },
    });
    return created.refs.find((ref: { typeId: string }) => ref.typeId === id(list)) as {
      typeId: string;
      recordId: string;
    };
  };
  const text = (fieldId: string, value: string) => ({ fieldId, value: { kind: "text", value } });
  await create("deal", [text(id("deal.name"), OTHER)]);
  const customer = await create("organization", [text(id("organization.name"), CUSTOMER)]);
  const dealFields = [
    text(id("deal.name"), NAME),
    text(remarksId, REMARKS.map((word) => `${word} is a line of the plain text field.`).join("\n")),
    {
      fieldId: id("deal.notes"),
      value: {
        kind: "richText",
        documentJson: JSON.stringify({
          type: "doc",
          content: NOTES.map((word) => ({
            type: "paragraph",
            content: [{ type: "text", text: `${word} is a paragraph of the formatted notes.` }],
          })),
        }),
      },
    },
  ];
  const deal = await create("deal", dealFields, [
    { relationId: id("deal.organizations"), direction: "outgoing", record: customer },
  ]);
  for (const line of LINES) {
    await create(
      "lineItem",
      [
        text(id("lineItem.name"), line),
        { fieldId: id("lineItem.quantity"), value: { kind: "decimal", value: "1", currency: null } },
      ],
      [{ relationId: id("lineItem.deal"), direction: "outgoing", record: deal }],
    );
  }
  return { customer, deal };
}

async function printed(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const paper = globalThis as typeof globalThis & { darkOnPaper?: boolean };
    window.addEventListener(
      "beforeprint",
      () => (paper.darkOnPaper = document.documentElement.classList.contains("dark")),
      { once: true },
    );
  });
  const margin = { top: "1cm", right: "1cm", bottom: "1cm", left: "1cm" };
  const { text } = await extractText(new Uint8Array(await page.pdf({ format: "A4", margin })), { mergePages: false });
  const darkOnPaper = await page.evaluate(
    () => (globalThis as typeof globalThis & { darkOnPaper?: boolean }).darkOnPaper,
  );
  return { sheets: text.map((sheet) => sheet.replace(/\s+/gu, " ").trim()), darkOnPaper };
}

async function expectWholeRecord(page: Page) {
  // The formatted notes are not in the server's HTML: the editor draws them once the page is hydrated.
  await expect(page.locator("[data-editor-content]").filter({ hasText: NOTES.at(-1) })).toBeAttached();
  const { sheets, darkOnPaper } = await printed(page);
  const all = sheets.join(" ");
  expect(sheets.length).toBeGreaterThan(3);
  expect(sheets.filter((sheet) => sheet.length < 40)).toEqual([]);
  expect(all).toContain(NAME);
  for (const words of [NOTES, REMARKS])
    expect(all.match(new RegExp(words[0].replace("001", "\\d{3}"), "gu"))).toEqual(words);
  expect(new Set(all.match(/line\d{3}/gu)).size).toBe(DEFAULT_DATA_VIEW_PAGE_SIZE);
  const range = `1-${DEFAULT_DATA_VIEW_PAGE_SIZE} of ${LINES.length}`;
  expect(all).toContain(range);
  for (const absent of [
    `${range} ${DEFAULT_DATA_VIEW_PAGE_SIZE}`,
    OTHER,
    "Dashboard",
    "Ask Mate",
    "Add Line item",
    "Add files",
    "Show more",
    "Activities",
    "All activity",
    "just now",
    "Choose a date",
    "Choose an option",
  ])
    expect(all).not.toContain(absent);
  expect(darkOnPaper).toBe(false);
}

test("a record prints whole on light paper, from its page and from the drawer above the list", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(240_000);
  const { deal } = await createPrintedDeal(page, database, companyId);
  const newestLine = LINES.at(-1)!;
  await page.emulateMedia({ colorScheme: "dark" });

  await page.goto(companyPath(companyId, `/records/${deal.typeId}/${deal.recordId}`));
  await expect(recordItem(page, newestLine)).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expectWholeRecord(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("navigation").first()).toBeVisible();

  await page.goto(companyPath(companyId, `/records/${deal.typeId}`));
  await openRecordDetails(page, NAME);
  const drawer = recordWindow(page);
  await expect(recordItem(page, newestLine)).toBeVisible();
  await expectWholeRecord(page);
  await expect(drawer).toBeVisible();

  await drawer.getByRole("tab", { name: "Activities", exact: true }).click();
  const newestEntry = drawer.getByRole("button", { name: /Record updated/ }).first();
  await expect(newestEntry).toBeVisible();
  await expect(recordItem(page, newestLine)).toBeHidden();
  await expectWholeRecord(page);
  await page.reload();
  await openRecordDetails(page, NAME);
  await expect(newestEntry).toBeVisible();
  await expectWholeRecord(page);

  await page.keyboard.press("Escape");
  await expect(recordWindow(page)).toHaveCount(0);
  const list = await printed(page);
  expect(list.sheets).toHaveLength(1);
  expect(list.sheets[0]).toContain("New Deal");
});

test("a record uses the whole width of a wide sheet while Mate stands beside it on the screen", async ({
  page,
  companyId,
}) => {
  cloudOnly("Mate is part of the cloud service only");
  await page.setViewportSize({ width: 1587, height: 1123 });
  const { typeId, recordId } = await createRecord(page, companyId, "service", { name: "Harbour survey" });
  await page.goto(companyPath(companyId, `/records/${typeId}/${recordId}`));
  const paper = page.locator("[data-record-paper]");
  const edges = async () => {
    const { x, width } = (await paper.boundingBox())!;
    return { left: Math.round(x), right: Math.round(x + width) };
  };
  await expect(paper).toBeVisible();
  await page.waitForLoadState("networkidle");

  await page.emulateMedia({ media: "print" });
  const alone = await edges();
  await page.emulateMedia({ media: "screen" });
  await page.locator("#nav-assistant").click();
  await expect(page.getByTestId("agent-panel")).toBeVisible();
  const beside = await edges();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("agent-panel")).toBeHidden();
  expect(await edges()).toEqual(alone);
  expect(alone.right).toBeGreaterThan(beside.right + 300);
});

test("of a record, a record above it and a window above both only the uppermost prints", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(240_000);
  const { deal } = await createPrintedDeal(page, database, companyId);
  const words = async () => (await printed(page)).sheets.join(" ");
  const createdEntry = page.getByRole("button", { name: /Record created/ });

  await page.goto(companyPath(companyId, `/records/${deal.typeId}/${deal.recordId}`));
  await page.locator("[data-relationship-chip]").getByRole("button", { name: `Open ${CUSTOMER}`, exact: true }).click();
  const drawer = recordWindow(page);
  await expect(drawer).toBeVisible();
  const upper = await words();
  expect(upper).toContain(CUSTOMER);
  expect(upper).toContain("Updated at");
  for (const absent of [NOTES[0], REMARKS[0], LINES.at(-1)!]) expect(upper).not.toContain(absent);

  await drawer.getByRole("tab", { name: "Activities", exact: true }).click();
  await drawer.locator(createdEntry).click();
  const entry = page.getByRole("dialog", { name: /^Record created at / });
  await expect(entry).toBeVisible();
  const above = await words();
  expect(above).toContain("Record created");
  expect(above).toContain(CUSTOMER);
  for (const absent of ["Updated at", NOTES[0], REMARKS[0], "Close"]) expect(above).not.toContain(absent);
  await expect(entry).toBeVisible();
});

test("a name that nobody can edit prints to its last word", async ({ page, database, companyId }) => {
  test.setTimeout(240_000);
  const { deal } = await createPrintedDeal(page, database, companyId);
  const model = await readModel(database, companyId);
  const calculated = RecordModelSchema.parse({
    ...model,
    fields: model.fields.map((field) =>
      field.id === presetId(companyId, "deal.name")
        ? {
            ...field,
            required: false,
            behavior: {
              kind: "snapshot",
              capture: "explicit",
              expression: { kind: "literal", value: { kind: "text", value: NAME } },
            },
          }
        : field,
    ),
  });
  await database.query('UPDATE "RecordSchemaRevision" SET snapshot=$1 WHERE "companyId"=$2 AND revision=$3', [
    JSON.stringify(calculated),
    companyId,
    model.revision,
  ]);
  await page.goto(companyPath(companyId, `/records/${deal.typeId}/${deal.recordId}`));
  await expect(page.locator("[data-record-paper] h2")).toHaveText(NAME);
  await expect(page.locator("[data-record-name-heading]")).toHaveCount(0);
  expect((await printed(page)).sheets[0]).toContain(NAME);
});
