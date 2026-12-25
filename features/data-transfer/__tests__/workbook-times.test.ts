import type { XlsxImportPort } from "@/features/data-transfer/import/xlsx/xlsx-import-plan";
import type { RecordDto, RecordField, RecordModel } from "@/features/records/record-model.schema";

import { describe, expect, it, vi } from "vitest";

import { XlsxImportWizardStore } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/xlsx-import-wizard.store";
import {
  companyName,
  fields,
  labels,
  model,
  PROJECT,
} from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";
import { readSpreadsheetWorkbook } from "@/features/data-transfer/import/xlsx/xlsx-workbook";

import { recordWorkbookSheets, writeRecordWorkbook } from "../export/record-workbook";

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

const visit: RecordField = {
  ...fields.kickoff,
  id: "20000000-0000-4000-8000-000000000900",
  label: "Visit",
  valueType: "dateTimeRange",
};
const projects: RecordModel = { ...model, fields: [...Object.values(fields), companyName, visit] };

type ImportedRecord = Parameters<XlsxImportPort>[0]["document"]["records"][number];
type Times = { kickoff: string | null; start: string | null; end: string | null };

const SUMMER_AND_WINTER: Times = {
  kickoff: "2026-07-01T12:30:00.000Z",
  start: "2026-07-31T22:15:00.000Z",
  end: "2026-12-24T17:00:00.000Z",
};

function project({ kickoff, start, end }: Times): RecordDto {
  return {
    ref: { typeId: PROJECT, recordId: "60000000-0000-4000-8000-000000000001" },
    version: 1,
    schemaRevision: projects.revision,
    createdAt: "2026-01-02T03:04:05.000Z",
    updatedAt: "2026-07-03T04:05:06.000Z",
    fields: [
      { fieldId: fields.name.id, result: { state: "value", value: { kind: "text", value: "Atlas" } } },
      { fieldId: fields.start.id, result: { state: "value", value: { kind: "date", value: "2026-07-01" } } },
      {
        fieldId: fields.kickoff.id,
        result: kickoff ? { state: "value", value: { kind: "dateTime", value: kickoff } } : { state: "missing" },
      },
      { fieldId: visit.id, result: { state: "value", value: { kind: "range", start, end } } },
    ],
    assignedUserIds: [],
    assignedUsers: [],
    memberUsers: [],
    relationships: [],
  };
}

function timesOf(record: ImportedRecord | null): Times {
  const valueOf = (fieldId: string) => {
    const result = record?.fields.find((field) => field.fieldId === fieldId)?.result;
    return result?.state === "value" ? result.value : null;
  };
  const kickoff = valueOf(fields.kickoff.id);
  const range = valueOf(visit.id);
  return {
    kickoff: kickoff?.kind === "dateTime" ? kickoff.value : null,
    start: range?.kind === "range" ? range.start : null,
    end: range?.kind === "range" ? range.end : null,
  };
}

async function exported(times: Times, timeZone?: string): Promise<ArrayBuffer> {
  const names = { ...labels, createdAt: "Created at", updatedAt: "Updated at", timeZone };
  const file = await writeRecordWorkbook(recordWorkbookSheets(projects, PROJECT, [project(times)], names));
  return new Uint8Array(file).buffer;
}

function csv(...lines: string[]): ArrayBuffer {
  return new Uint8Array(new TextEncoder().encode(lines.join("\n"))).buffer;
}

async function firstRow(file: ArrayBuffer): Promise<Record<string, unknown>> {
  const read = await readSpreadsheetWorkbook("projects.xlsx", file);
  if (!read.ok) throw new Error(read.problem);
  const [{ headers, rows }] = read.workbook.sheets;
  return Object.fromEntries(headers.map((header, column) => [header, rows[0].cells[column]]));
}

async function imported(file: ArrayBuffer, timeZone: string, stored: RecordDto[] = []) {
  const importRecords = vi.fn<XlsxImportPort>().mockResolvedValue({
    ok: true,
    data: { created: 0, updated: 0, linked: 0, schemaRevision: projects.revision },
  });
  const ports = {
    importRecords,
    queryRecords: () => Promise.resolve({ ok: true, data: { records: stored, total: stored.length } }),
    listChoices: () => Promise.resolve({ ok: true, data: { records: [], total: 0 } }),
    readList: () => Promise.resolve(null),
    listMembers: () => Promise.resolve({ members: [], totalPages: 1 }),
  };
  const store = new XlsxImportWizardStore(projects, PROJECT, labels, ports as never, "en", null, timeZone);
  await store.load("projects.csv", Promise.resolve(file));
  for (const step of ["mapping", "preview", "mode"]) {
    await store.advance(String);
    expect(store.step).toBe(step);
  }
  if (stored.length) await store.setMode("update");
  await store.advance(({ code }) => code);
  expect(store.summary?.failed).toEqual([]);
  return importRecords.mock.calls.flatMap(([{ document }]) => document.records)[0] ?? null;
}

describe("times in an exported workbook", () => {
  it.each([
    [BERLIN, "2026-07-01T14:30", "2026-08-01T00:15", "2026-12-24T18:00", "2026-01-02T04:04", "2026-07-03T06:05"],
    [NEW_YORK, "2026-07-01T08:30", "2026-07-31T18:15", "2026-12-24T12:00", "2026-01-01T22:04", "2026-07-03T00:05"],
    [
      "Asia/Kathmandu",
      "2026-07-01T18:15",
      "2026-08-01T04:00",
      "2026-12-24T22:45",
      "2026-01-02T08:49",
      "2026-07-03T09:50",
    ],
    ["UTC", "2026-07-01T12:30", "2026-07-31T22:15", "2026-12-24T17:00", "2026-01-02T03:04", "2026-07-03T04:05"],
  ])(
    "stand as in the app in %s, under a heading that names it, and come back as the same moments",
    async (timeZone, kickoff, start, end, createdAt, updatedAt) => {
      const file = await exported(SUMMER_AND_WINTER, timeZone);
      const row = await firstRow(file);
      const written = Object.entries(row).flatMap(([header, cell]) =>
        cell instanceof Date ? [[header, cell.toISOString().slice(0, 16)]] : [],
      );
      expect(written).toEqual([
        ["Start date", "2026-07-01T00:00"],
        [`Kickoff (${timeZone})`, kickoff],
        [`Visit (From) (${timeZone})`, start],
        [`Visit (Until) (${timeZone})`, end],
        [`Created at (${timeZone})`, createdAt],
        [`Updated at (${timeZone})`, updatedAt],
      ]);

      expect(timesOf(await imported(file, timeZone))).toEqual(SUMMER_AND_WINTER);
    },
  );

  it("come back as the same moments for a person in another time zone", async () => {
    expect(timesOf(await imported(await exported(SUMMER_AND_WINTER, BERLIN), NEW_YORK))).toEqual(SUMMER_AND_WINTER);
  });

  it("are in UTC when no heading names a time zone, as in an older file or one from the API", async () => {
    const file = await exported(SUMMER_AND_WINTER);
    expect(Object.keys(await firstRow(file))).toEqual(
      expect.arrayContaining(["Kickoff", "Visit (From)", "Visit (Until)", "Created at", "Updated at"]),
    );
    expect(timesOf(await imported(file, BERLIN))).toEqual(SUMMER_AND_WINTER);
  });
});

describe("times in a table of another program", () => {
  const written = [
    "Name;Kickoff;Visit (From);Visit (Until)",
    "Atlas;2026-07-01 14:30;2026-08-01 00:15;24.12.2026 18:00",
  ];

  it("are in the time zone of the person who imports them", async () => {
    expect(timesOf(await imported(csv(...written), BERLIN))).toEqual(SUMMER_AND_WINTER);
    expect(timesOf(await imported(csv(...written), NEW_YORK))).toEqual({
      kickoff: "2026-07-01T18:30:00.000Z",
      start: "2026-08-01T04:15:00.000Z",
      end: "2026-12-24T23:00:00.000Z",
    });
  });

  it.each([
    [BERLIN, "2026-03-29 02:30", "2026-03-29T01:30:00.000Z", "2026-10-25 02:30", "2026-10-25T00:30:00.000Z"],
    [NEW_YORK, "2026-03-08 02:30", "2026-03-08T07:30:00.000Z", "2026-11-01 01:30", "2026-11-01T05:30:00.000Z"],
  ])(
    "take the hour that %s skips and the one it repeats as the calendar does",
    async (timeZone, skipped, start, repeated, end) => {
      const file = csv("Name;Kickoff;Visit (From);Visit (Until)", `Atlas;${skipped};${skipped};${repeated}`);
      expect(timesOf(await imported(file, timeZone))).toEqual({ kickoff: start, start, end });
    },
  );

  it("correct times that an earlier import of the same table read in UTC", async () => {
    const wrong = project({
      kickoff: "2026-07-01T14:30:00.000Z",
      start: "2026-08-01T00:15:00.000Z",
      end: "2026-12-24T18:00:00.000Z",
    });
    expect(timesOf(await imported(csv(...written), BERLIN, [wrong]))).toEqual(SUMMER_AND_WINTER);
  });
});

describe("times that an import repeats", () => {
  const precise: Times = {
    kickoff: "2026-10-25T01:30:45.250Z",
    start: "2026-10-25T01:15:30.000Z",
    end: "2026-10-25T01:45:59.999Z",
  };

  it.each([
    ["the exported workbook", () => exported(precise, BERLIN)],
    [
      "the workbook saved as a table without seconds",
      () =>
        csv(
          `Name;Kickoff (${BERLIN});Visit (From) (${BERLIN});Visit (Until) (${BERLIN})`,
          "Atlas;2026-10-25 02:30;2026-10-25 02:15;2026-10-25 02:45",
        ),
    ],
  ])("keep the second hour of a clock change and their seconds in %s", async (_, file) => {
    expect(timesOf(await imported(await file(), NEW_YORK, [project(precise)]))).toEqual(precise);
  });

  it("change when the file holds another time", async () => {
    const file = csv(`Name;Kickoff (${BERLIN});Visit (From) (${BERLIN})`, "Atlas;2026-10-25 02:31;2026-10-25 02:15");
    expect(timesOf(await imported(file, NEW_YORK, [project(precise)]))).toMatchObject({
      kickoff: "2026-10-25T00:31:00.000Z",
    });
  });
});
