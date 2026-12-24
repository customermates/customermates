import type { TemplateSlug } from "@/core/templates/template-registry";
import type { AppLocale } from "@/i18n/locale-registry";
import type { XlsxRow } from "../xlsx-workbook";

import { getTemplate, getTemplateText } from "@/core/templates/__tests__/template-fixtures";
import { compileTemplate } from "@/core/templates/compile-template";
import {
  emptyWorkspaceModel,
  prepareConfiguration,
  SETUP_ID,
  SETUP_LABELS,
} from "@/features/workspace-setup/__tests__/setup-harness";
import { compileSetupRecordModel } from "@/features/workspace-setup/setup-model-compiler";
import { SetupPlanSchema } from "@/features/workspace-setup/setup-plan.schema";
import { createSetupResolver } from "@/features/workspace-setup/setup-references";

export async function setupPeopleList(slug: TemplateSlug, locale: AppLocale) {
  const plan = SetupPlanSchema.parse(compileTemplate(getTemplate(slug), getTemplateText(slug, locale)).plan);
  const model = emptyWorkspaceModel();
  const compiled = compileSetupRecordModel(plan, { setupId: SETUP_ID, model, labels: SETUP_LABELS });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
  const prepared = await prepareConfiguration(compiled.data, model);
  const resolver = createSetupResolver(plan, { model: prepared.model, references: prepared.preview.references });
  const key = plan.recordModel.lists.find((list) => list.role === "people")?.key ?? "";
  const typeId = resolver.list(key);
  const nameFieldId = resolver.field(`${key}.name`);
  if (!typeId || !nameFieldId) throw new Error(`Template ${slug} has no list of people`);
  return {
    model: {
      ...prepared.model,
      types: prepared.model.types.filter((type) => type.id === typeId),
      fields: prepared.model.fields.filter((field) => field.typeId === typeId),
      relationships: prepared.model.relationships.filter((relation) =>
        [relation.sourceTypeId, relation.targetTypeId].includes(typeId),
      ),
    },
    typeId,
    nameFieldId,
    companyFieldId: resolver.field(`${key}.companyName`),
    fieldLabelled: (label: string) =>
      prepared.model.fields.find((field) => field.typeId === typeId && field.label === label)?.id,
    company: prepared.model.relationships.find(
      (relation) => relation.sourceTypeId === typeId && relation.targetTypeId !== typeId,
    ),
  };
}

type XlsxTable = { headers: string[]; rows: XlsxRow[] };

function table(headers: string[], rows: string[][]): XlsxTable {
  return { headers, rows: rows.map((cells, index) => ({ sheetRow: index + 2, cells })) };
}

const PEOPLE = [
  ["Ada", "Lovelace", "Analytical GmbH", "ada@analytical.test", "+49 40 5550001"],
  ["Grace", "Hopper", "Compiler AG", "grace@compiler.test", "+49 40 5550002"],
  ["Alan", "Turing", "Analytical GmbH", "alan@analytical.test", "+49 40 5550003"],
];

export const PEOPLE_NAMES = PEOPLE.map(([first, last]) => `${first} ${last}`);

const ordinaryRows = PEOPLE.map(([first, last, company, email, phone]) => [
  `${first} ${last}`,
  company,
  email,
  phone,
  "Hamburg",
  "2026-11-03",
  "Call in January",
]);

const hubspotRows = PEOPLE.map(([first, last, company, email, phone], index) => [
  String(90_001 + index),
  first,
  last,
  email,
  phone,
  "Jonas Test",
  company,
  "2026-11-03 09:30",
  "New",
  "Marketing contact",
  "2025-06-02 10:00",
]);

export const ORDINARY_LISTS: Record<"en" | "de", XlsxTable> = {
  en: table(["Name", "Company", "Email", "Phone", "City", "Last contact", "Notes"], ordinaryRows),
  de: table(["Name", "Firma", "E-Mail", "Telefon", "Ort", "Letzter Kontakt", "Notiz"], ordinaryRows),
};

export const HUBSPOT_LISTS: Record<"en" | "de", XlsxTable> = {
  en: table(
    [
      "Record ID",
      "First Name",
      "Last Name",
      "Email",
      "Phone Number",
      "Contact owner",
      "Associated Company",
      "Last Activity Date",
      "Lead Status",
      "Marketing contact status",
      "Create Date",
    ],
    hubspotRows,
  ),
  de: table(
    [
      "Datensatz-ID",
      "Vorname",
      "Nachname",
      "E-Mail",
      "Telefonnummer",
      "Zuständiger Mitarbeiter",
      "Zugeordnetes Unternehmen",
      "Datum der letzten Aktivität",
      "Lead-Status",
      "Marketing-Kontaktstatus",
      "Erstellungsdatum",
    ],
    hubspotRows,
  ),
};
