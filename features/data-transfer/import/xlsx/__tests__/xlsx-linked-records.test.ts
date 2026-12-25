import type { RecordFieldView, RecordModelView } from "@/features/records/record-model.schema";
import type { XlsxImportPort, XlsxLookups } from "../xlsx-import-plan";

import { describe, expect, it, vi } from "vitest";

import { ImportRecordsSchema } from "@/features/data-transfer/record-transfer.schema";

import { createXlsxLinkedRecords, xlsxNameOnlyField, xlsxNewNames } from "../xlsx-linked-records";
import {
  COMPANY,
  companyName,
  CONTACT_COMPANY,
  contactModel,
  model,
  PERSON,
  personModel,
  PROJECT_COMPANY,
} from "./xlsx-fixture";

const acme = { typeId: COMPANY, recordId: "40000000-0000-4000-8000-000000000001" };
const contacts = contactModel();
const legalForm: RecordFieldView = {
  ...companyName,
  id: "20000000-0000-4000-8000-000000000901",
  label: "Legal form",
};

function companies(change: Partial<RecordModelView["types"][number]>): RecordModelView {
  return { ...model, types: model.types.map((type) => (type.id === COMPANY ? { ...type, ...change } : type)) };
}

function withField(field: RecordFieldView): RecordModelView {
  return { ...model, fields: [...model.fields, field] };
}

describe("lists whose records need only a name", () => {
  const defaulted: RecordFieldView = {
    ...legalForm,
    behavior: { kind: "input", defaultValue: { kind: "text", value: "Ltd" } },
  };

  it.each<[string, RecordModelView, string, string | null]>([
    ["requires only its name", model, COMPANY, companyName.id],
    ["requires a second field", withField(legalForm), COMPANY, null],
    ["requires a second field that has a default value", withField(defaulted), COMPANY, companyName.id],
    ["requires a second field that is archived", withField({ ...legalForm, archived: true }), COMPANY, companyName.id],
    ["calculates its name", personModel, PERSON, null],
    ["is archived", companies({ archived: true }), COMPANY, null],
    ["is part of another list", companies({ embedded: true }), COMPANY, null],
    ["is not known", model, PERSON, null],
  ])("are told from a list that %s", (_, listModel, typeId, expected) => {
    expect(xlsxNameOnlyField(listModel, typeId)).toBe(expected);
  });
});

const note = (value: string, newRecordTypeId?: string) => ({
  sheetRow: 2,
  column: "Company",
  code: "unknownRecord" as const,
  value,
  newRecordTypeId,
});

describe("names a file adds to a linked list", () => {
  it("counts a name once, however its capitals and spaces are written", () => {
    const names = xlsxNewNames([
      note("Initech", COMPANY),
      note(" INITECH ", COMPANY),
      note("Umbrella  Corp", COMPANY),
      note("umbrella corp", COMPANY),
      note("C GmbH", COMPANY),
      note("C++ GmbH", COMPANY),
      note("Hooli"),
      note("Ada", PERSON),
    ]);
    expect([...names]).toEqual([
      [COMPANY, ["Initech", "Umbrella Corp", "C GmbH", "C++ GmbH"]],
      [PERSON, ["Ada"]],
    ]);
  });
});

describe("new records of a linked list", () => {
  const lookups: XlsxLookups = {
    members: [],
    relations: new Map([
      [
        CONTACT_COMPANY,
        { byTitle: new Map([["acme", [acme]]]), byId: new Map([[acme.recordId, acme]]), complete: true },
      ],
      [PROJECT_COMPANY, { byTitle: new Map([["acme", [acme]]]), byId: new Map(), complete: true }],
    ]),
  };

  async function create(names: string[], importRecords: XlsxImportPort, onProgress = vi.fn()) {
    let counter = 0;
    const result = await createXlsxLinkedRecords({
      lists: [{ typeId: COMPANY, nameFieldId: companyName.id, names }],
      relations: contacts.relationships,
      lookups,
      schemaRevision: contacts.revision,
      sessionKey: "60000000-0000-4000-8000-000000000001",
      now: "2026-10-12T10:00:00.000Z",
      newId: () => `50000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`,
      importRecords,
      onProgress,
    });
    return { ...result, onProgress, index: result.lookups.relations.get(CONTACT_COMPANY) };
  }

  const imported = (created: number) =>
    Promise.resolve({ ok: true as const, data: { created, updated: 0, linked: 0, schemaRevision: contacts.revision } });

  it("go through the import of their own list with nothing but the name", async () => {
    const importRecords = vi.fn<XlsxImportPort>(({ document }) => imported(document.records.length));
    const {
      index,
      created,
      stopped,
      onProgress,
      lookups: known,
    } = await create(["Initech", "Umbrella"], importRecords);

    expect(importRecords).toHaveBeenCalledOnce();
    const [input] = importRecords.mock.calls[0];
    expect(ImportRecordsSchema.parse(input)).toEqual(input);
    expect(input).toMatchObject({
      mode: "create",
      idempotencyKey: `60000000-0000-4000-8000-000000000001:${COMPANY}:0`,
      document: { typeId: COMPANY, links: [] },
    });
    expect(input.document.records.map(({ ref, fields, assignedUserIds }) => [ref, fields, assignedUserIds])).toEqual(
      ["Initech", "Umbrella"].map((value, position) => [
        { typeId: COMPANY, recordId: `50000000-0000-4000-8000-00000000000${position + 1}` },
        [{ fieldId: companyName.id, result: { state: "value", value: { kind: "text", value } } }],
        undefined,
      ]),
    );

    const [initech] = input.document.records.map(({ ref }) => ref);
    expect([created, stopped]).toEqual([new Map([[COMPANY, 2]]), undefined]);
    expect(index?.byTitle.get("initech")).toEqual([initech]);
    expect(index?.byTitle.get("acme")).toEqual([acme]);
    expect(index?.byId.get(initech.recordId)).toEqual(initech);
    expect(known.relations.get(PROJECT_COMPANY)?.byTitle.get("initech")).toEqual([initech]);
    expect(lookups.relations.get(CONTACT_COMPANY)?.byTitle.has("initech")).toBe(false);
    expect(onProgress).toHaveBeenLastCalledWith(2);
  });

  it("keep the reason of a name that cannot be created", async () => {
    const importRecords: XlsxImportPort = ({ document }) => {
      const names = document.records.map(({ fields }) => JSON.stringify(fields));
      return names.some((name) => name.includes("Umbrella"))
        ? Promise.resolve({ ok: false, message: "Name not allowed.", fatal: false })
        : imported(document.records.length);
    };
    const { index, created, stopped } = await create(["Initech", "Umbrella"], importRecords);
    expect([created, stopped]).toEqual([new Map([[COMPANY, 1]]), undefined]);
    expect(index?.byTitle.has("umbrella")).toBe(false);
    expect(index?.notCreated).toEqual(new Map([["umbrella", "Name not allowed."]]));
  });

  it("stop the import when the server does not take any more", async () => {
    const importRecords = vi.fn<XlsxImportPort>(() =>
      Promise.resolve({ ok: false, message: "Lists changed.", fatal: true }),
    );
    const { created, stopped } = await create(["Initech", "Umbrella"], importRecords);
    expect(importRecords).toHaveBeenCalledOnce();
    expect([created, stopped]).toEqual([new Map([[COMPANY, 0]]), "Lists changed."]);
  });
});
