import { describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);

import { hasTemplateText } from "@/core/templates/__tests__/template-fixtures";
import { TEMPLATE_SLUGS } from "@/core/templates/template-registry";
import { APP_LOCALES } from "@/i18n/locale-registry";

import { planXlsxImport } from "../xlsx-import-plan";
import { autoMapXlsxColumns, xlsxTargetOptions, XLSX_CHANNELS_KEY, XLSX_SKIP_KEY } from "../xlsx-mapping";
import { labels } from "./xlsx-fixture";
import { HUBSPOT_LISTS, ORDINARY_LISTS, PEOPLE_NAMES, setupPeopleList } from "./xlsx-setup-fixture";

const CASES = TEMPLATE_SLUGS.flatMap((slug) =>
  APP_LOCALES.filter((locale) => hasTemplateText(slug, locale)).map((locale) => ({ slug, locale })),
);

type PeopleList = Awaited<ReturnType<typeof setupPeopleList>>;

function importInto(list: PeopleList, { headers, rows }: (typeof ORDINARY_LISTS)["en"]) {
  const options = xlsxTargetOptions(list.model, list.typeId, labels, headers);
  const mapping = autoMapXlsxColumns(headers, options, rows);
  const plan = planXlsxImport(
    {
      model: list.model,
      typeId: list.typeId,
      headers,
      rows,
      mapping: mapping.map((key) => (key.startsWith("relationship:") ? XLSX_SKIP_KEY : key)),
      options,
      lookups: { members: [], relations: new Map() },
      locale: "en",
      timeZone: "UTC",
    },
    "create",
    null,
    null,
    () => crypto.randomUUID(),
    "2026-12-24T10:00:00.000Z",
  );
  return {
    mapping,
    issues: plan.flatMap((row) => row.issues),
    names: plan.map((row) => {
      const result = row.record?.fields.find((field) => field.fieldId === list.nameFieldId)?.result;
      return result?.state === "value" && result.value.kind === "text" ? result.value.value : null;
    }),
  };
}

describe("the first import into the people list of a new workspace", () => {
  it.each(CASES)("reads an ordinary list and a HubSpot export into $slug in $locale", async ({ slug, locale }) => {
    const list = await setupPeopleList(slug, locale);
    const name = `field:${list.nameFieldId}`;
    const company = list.company
      ? `relationship:${list.company.id}`
      : list.companyFieldId
        ? `field:${list.companyFieldId}`
        : XLSX_SKIP_KEY;
    for (const language of ["en", "de"] as const) {
      const ordinary = importInto(list, ORDINARY_LISTS[language]);
      const lastContact = list.fieldLabelled(ORDINARY_LISTS[language].headers[5]);
      expect(ordinary.mapping).toEqual([
        name,
        company,
        XLSX_CHANNELS_KEY,
        XLSX_CHANNELS_KEY,
        XLSX_SKIP_KEY,
        lastContact ? `field:${lastContact}` : XLSX_SKIP_KEY,
        XLSX_SKIP_KEY,
      ]);
      expect(ordinary.issues).toEqual([]);
      expect(ordinary.names).toEqual(PEOPLE_NAMES);

      const hubspot = importInto(list, HUBSPOT_LISTS[language]);
      expect(hubspot.mapping).toEqual([
        XLSX_SKIP_KEY,
        `${name}:first`,
        `${name}:last`,
        XLSX_CHANNELS_KEY,
        XLSX_CHANNELS_KEY,
        XLSX_SKIP_KEY,
        company,
        XLSX_SKIP_KEY,
        XLSX_SKIP_KEY,
        XLSX_SKIP_KEY,
        XLSX_SKIP_KEY,
      ]);
      expect(hubspot.issues).toEqual([]);
      expect(hubspot.names).toEqual(PEOPLE_NAMES);
    }
  });
});
