import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";
import type { TemplateBundle } from "../../features/templates/template-spec.schema";

import ExcelJS from "exceljs";

import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { compileTemplate } from "../../features/templates/compile-template";
import { compileSetupRecordModel } from "../../features/workspace-setup/setup-model-compiler";
import { SetupPlanSchema } from "../../features/workspace-setup/setup-plan.schema";
import {
  setupListReference,
  setupNameReference,
  setupRelationshipReference,
} from "../../features/workspace-setup/setup-references";
import { postOk } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test as base } from "./fixtures";
import { createBrowserWorkspace, removeBrowserWorkspace } from "./workspace";

const LANGUAGES = {
  en: {
    browserLocale: "en-GB",
    messages: englishMessages,
    created: "records created",
    ordinaryHeaders: ["Name", "Company", "Email", "Phone", "City", "Last contact", "Notes"],
    exportName: "hubspot-crm-exports-all-contacts.csv",
    exportSeparator: ",",
    exportHeaders: [
      "Record ID",
      "First Name",
      "Last Name",
      "Email",
      "Phone Number",
      "Contact owner",
      "Associated Company",
      "Last Activity Date",
      "Lead Status",
    ],
    localPhone: (index: number) => `020 7946 0${pad(index)}`,
    savedPhone: (index: number) => `+442079460${pad(index)}`,
  },
  de: {
    browserLocale: "de-DE",
    messages: germanMessages,
    created: "Datensätze angelegt",
    ordinaryHeaders: ["Name", "Firma", "E-Mail", "Telefon", "Ort", "Letzter Kontakt", "Notizen"],
    exportName: "kontakte.csv",
    exportSeparator: ";",
    exportHeaders: [
      "Datensatz-ID",
      "Vorname",
      "Nachname",
      "E-Mail",
      "Telefonnummer",
      "Kontaktinhaber",
      "Unternehmen",
      "Letzte Aktivität",
      "Lead-Status",
    ],
    localPhone: (index: number) => `030 23125${pad(index)}`,
    savedPhone: (index: number) => `+493023125${pad(index)}`,
  },
} as const;
type Language = keyof typeof LANGUAGES;

type SetupLists = {
  contacts: string;
  contactName: string;
  clients: string;
  clientName: string;
  contactClient: string;
};
type ImportFile = { name: string; mimeType: string; buffer: Buffer };

const test = base.extend<{ language: Language; lists: SetupLists }>({
  language: ["en", { option: true }],
  locale: async ({ language }, use) => use(LANGUAGES[language].browserLocale),
  workspace: async ({ database }, use) => {
    const workspace = await createBrowserWorkspace(database, "Set up workspace", false);
    try {
      await use(workspace);
    } finally {
      await removeBrowserWorkspace(database, workspace);
    }
  },
  lists: async ({ page, database, workspace, language }, use) => {
    await database.query('UPDATE "User" SET "displayLanguage"=$1 WHERE id=$2', [language, workspace.userId]);
    const template: TemplateBundle = JSON.parse(await readFile("features/templates/bundles/client-tracker.json", "utf8"));
    const { plan } = compileTemplate(template.spec, template.text[language]);
    const { RecordModel, WorkspaceSetup, Common } = LANGUAGES[language].messages;
    const compiled = compileSetupRecordModel(SetupPlanSchema.parse(plan), {
      setupId: randomUUID(),
      model: { revision: 0, types: [], fields: [], relationships: [], accessPresets: [], capabilities: [] },
      labels: {
        channels: Common.table.columns.channels,
        avatar: Common.table.columns.avatarUrl,
        value: WorkspaceSetup.anchors.value,
        price: WorkspaceSetup.anchors.price,
        lineItem: RecordModel.lineItem,
        lineItems: RecordModel.lineItems,
        quantity: RecordModel.lineFields.quantity,
        effectivePrice: RecordModel.lineFields.effectivePrice,
        amount: RecordModel.lineFields.amount,
      },
    });
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
    const applied = await postOk(page, "/api/v1/model/apply", compiled.data);
    const idOf = (reference: string): string =>
      applied.references.find((entry: { reference: string }) => entry.reference === reference).id;
    await use({
      contacts: idOf(setupListReference("contacts")),
      contactName: idOf(setupNameReference("contacts")),
      clients: idOf(setupListReference("clients")),
      clientName: idOf(setupNameReference("clients")),
      contactClient: idOf(setupRelationshipReference("contactClient")),
    });
  },
});

const FIRST_NAMES = ["Mia", "Paul", "Lena", "Jörg", "Uwe", "Søren", "Tom", "Bärbel", "Anna", "Kübra"];
const LAST_NAMES = ["Kaya", "Jäger", "Berg", "Holm", "Rossi", "Weiß", "Novak", "Lind"];

function pad(index: number) {
  return String(index).padStart(3, "0");
}

function people(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    first: FIRST_NAMES[index % FIRST_NAMES.length],
    last: LAST_NAMES[Math.floor(index / FIRST_NAMES.length)],
    company: `Atelier ${Math.floor(index / 4) + 1}`,
    email: `person${pad(index)}@example.test`,
  }));
}

async function ordinaryList(language: Language, count: number): Promise<ImportFile> {
  const { ordinaryHeaders, localPhone } = LANGUAGES[language];
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("2026");
  sheet.addRow([...ordinaryHeaders]);
  for (const [index, person] of people(count).entries()) {
    sheet.addRow([
      `${person.first} ${person.last}`,
      person.company,
      person.email,
      localPhone(index),
      "Berlin",
      "2026-11-03",
      index % 3 ? "" : "Met at the fair",
    ]);
  }
  return {
    name: "clients.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  };
}

function exportedList(language: Language, count: number): ImportFile {
  const { exportHeaders, exportName, exportSeparator, savedPhone } = LANGUAGES[language];
  const rows = people(count).map((person, index) => [
    String(90_001 + index),
    person.first,
    person.last,
    person.email,
    savedPhone(index),
    "Jonas Test",
    person.company,
    "2026-11-14 09:30",
    "Open",
  ]);
  const text = [exportHeaders, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(exportSeparator)).join("\n");
  return { name: exportName, mimeType: "text/csv", buffer: Buffer.from(text) };
}

function expectedContacts(language: Language, count: number, company: (name: string) => string | null) {
  return people(count).map((person, index) => ({
    name: `${person.first} ${person.last}`,
    company: company(person.company),
    email: person.email,
    phone: LANGUAGES[language].savedPhone(index),
  }));
}

async function openStep(dialog: Locator, language: Language, step: number) {
  const { next, progress } = LANGUAGES[language].messages.DataTransfer.xlsxImport;
  await dialog.getByRole("button", { name: next, exact: true }).click();
  await expect(dialog).toContainText(progress.replace("{current}", String(step)).replace("{total}", "5"));
}

async function openPreview(page: Page, companyId: string, lists: SetupLists, language: Language, file: ImportFile) {
  await page.goto(companyPath(companyId, `/records/${lists.contacts}`, language));
  await page.locator("#records-more").click();
  const { action } = LANGUAGES[language].messages.DataTransfer.import;
  await page.getByRole("menuitem", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles(file);
  for (const step of [2, 3]) await openStep(dialog, language, step);
  return dialog;
}

async function importRows(dialog: Locator, language: Language, count: number) {
  const { messages, created } = LANGUAGES[language];
  await openStep(dialog, language, 4);
  await dialog.getByRole("button", { name: messages.DataTransfer.recordImport.submit, exact: true }).click();
  await expect(dialog.getByTestId("xlsx-import-summary")).toContainText(`${count} ${created}`, { timeout: 60_000 });
}

async function savedContacts(database: Client, companyId: string, lists: SetupLists) {
  const channel = (channelClass: string) =>
    `(SELECT i.value FROM "RecordIdentityLink" il JOIN "RecordIdentity" i ON i."companyId"=il."companyId" AND i.id=il."identityId"
      WHERE il."companyId"=v."companyId" AND il."recordId"=v."recordId" AND i."channelClass"='${channelClass}')`;
  const { rows } = await database.query(
    `SELECT v."textValue" AS name, ${channel("email")} AS email, ${channel("phone")} AS phone,
      (SELECT c."textValue" FROM "RecordLink" l JOIN "RecordValue" c ON c."companyId"=l."companyId" AND c."recordId"=l."targetId" AND c."fieldId"=$4
        WHERE l."companyId"=v."companyId" AND l."relationId"=$3 AND l."sourceId"=v."recordId" AND l."deletedAt" IS NULL) AS company
     FROM "RecordValue" v WHERE v."companyId"=$1 AND v."fieldId"=$2 ORDER BY email`,
    [companyId, lists.contactName, lists.contactClient, lists.clientName],
  );
  return rows;
}

async function savedCompanies(database: Client, companyId: string, lists: SetupLists) {
  const { rows } = await database.query<{ name: string }>(
    'SELECT "textValue" AS name FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2',
    [companyId, lists.clientName],
  );
  return rows.map(({ name }) => name).sort();
}

for (const language of Object.keys(LANGUAGES) as Language[]) {
  test.describe(`the first import into the lists of the setup (${language})`, () => {
    test.use({ language });

    test("brings an ordinary list in at the first try, with its companies and its local phone numbers", async ({
      page,
      database,
      companyId,
      lists,
    }, testInfo) => {
      test.setTimeout(180_000);
      const errors = collectPageErrors(page);

      const dialog = await openPreview(page, companyId, lists, language, await ordinaryList(language, 80));
      await expect(dialog.locator("#xlsx-import-phone-country")).toBeVisible();
      await dialog.locator("#xlsx-import-create-companies").check();
      await page.screenshot({ path: testInfo.outputPath("first-import-preview.png"), fullPage: true });
      await importRows(dialog, language, 80);
      await page.screenshot({ path: testInfo.outputPath("first-import-result.png"), fullPage: true });

      expect(await savedContacts(database, companyId, lists)).toEqual(expectedContacts(language, 80, (name) => name));
      expect(await savedCompanies(database, companyId, lists)).toEqual(
        [...new Set(people(80).map(({ company }) => company))].sort(),
      );
      expect(errors).toEqual([]);
    });

    test("joins the first and the last name of an export from another CRM", async ({
      page,
      database,
      companyId,
      lists,
    }) => {
      test.setTimeout(180_000);
      const errors = collectPageErrors(page);

      const dialog = await openPreview(page, companyId, lists, language, exportedList(language, 60));
      await expect(dialog.locator("#xlsx-import-phone-country")).toHaveCount(0);
      await dialog.locator("#xlsx-import-create-companies").check();
      await importRows(dialog, language, 60);

      expect(await savedContacts(database, companyId, lists)).toEqual(expectedContacts(language, 60, (name) => name));
      expect(errors).toEqual([]);
    });
  });
}

test("keeps every row when the new companies are left out and names those companies", async ({
  page,
  database,
  companyId,
  lists,
  language,
}) => {
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);

  const dialog = await openPreview(page, companyId, lists, language, exportedList(language, 6));
  await dialog.locator("#xlsx-import-create-companies").uncheck();
  const { unknownRecord } = LANGUAGES[language].messages.DataTransfer.xlsxImport.issues;
  const company = dialog.getByRole("cell").filter({ hasText: unknownRecord.replace("{value}", "Atelier 1") }).first();
  await expect(company).toBeVisible();
  await expect.poll(() => company.evaluate((cell) => cell.scrollWidth <= cell.clientWidth)).toBe(true);
  await importRows(dialog, language, 6);
  for (const name of ["Atelier 1", "Atelier 2"]) await expect(dialog).toContainText(name);

  expect(await savedContacts(database, companyId, lists)).toEqual(expectedContacts(language, 6, () => null));
  expect(await savedCompanies(database, companyId, lists)).toEqual([]);
  expect(errors).toEqual([]);
});
