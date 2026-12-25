import type { RecordModelView, RecordRef } from "@/features/records/record-model.schema";
import type { XlsxImportPort, XlsxLookups, XlsxNote } from "./xlsx-import-plan";
import type { XlsxRecordIndex } from "./xlsx-values";

import { isRecordFieldWritable } from "@/features/records/record-input-value";
import { matchOptionKey } from "@/features/data-transfer/spreadsheet/spreadsheet-values";

import { runXlsxImport, xlsxMissingFields } from "./xlsx-import-plan";
import { distinctXlsxNames } from "./xlsx-values";

export type XlsxNewRecords = { typeId: string; nameFieldId: string; names: string[] };

type XlsxLinkedRecords = { lookups: XlsxLookups; created: Map<string, number>; stopped?: string };

export function xlsxNameOnlyField(model: RecordModelView, typeId: string): string | null {
  const type = model.types.find((candidate) => candidate.id === typeId && !candidate.archived && !candidate.embedded);
  const name = model.fields.find((field) => field.id === type?.primaryFieldId && !field.archived);
  if (!name || name.valueType !== "text" || name.multiple || !isRecordFieldWritable(name)) return null;
  const needed = xlsxMissingFields({ model, typeId, mapping: [], options: [] });
  return needed.every((field) => field.id === name.id) ? name.id : null;
}

export function xlsxNewNames(notes: XlsxNote[]): Map<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const { newRecordTypeId, value } of notes) {
    if (!newRecordTypeId || !value) continue;
    const names = lists.get(newRecordTypeId) ?? [];
    names.push(value.normalize("NFC").trim().replace(/\s+/g, " "));
    lists.set(newRecordTypeId, names);
  }
  return new Map([...lists].map(([typeId, names]) => [typeId, distinctXlsxNames(names)]));
}

function withNewRecords(
  index: XlsxRecordIndex,
  created: Map<string, RecordRef>,
  notCreated: Map<string, string>,
): XlsxRecordIndex {
  return {
    ...index,
    byTitle: new Map([...index.byTitle, ...[...created].map(([key, ref]): [string, RecordRef[]] => [key, [ref]])]),
    byId: new Map([...index.byId, ...[...created.values()].map((ref) => [ref.recordId, ref] as const)]),
    notCreated,
  };
}

export async function createXlsxLinkedRecords(options: {
  lists: XlsxNewRecords[];
  relations: RecordModelView["relationships"];
  lookups: XlsxLookups;
  schemaRevision: number;
  sessionKey: string;
  now: string;
  newId: () => string;
  importRecords: XlsxImportPort;
  onProgress?: (processed: number) => void;
}): Promise<XlsxLinkedRecords> {
  const relations = new Map(options.lookups.relations);
  const created = new Map<string, number>();
  let stopped: string | undefined;
  let finished = 0;
  for (const { typeId, nameFieldId, names } of options.lists) {
    const refs = names.map((): RecordRef => ({ typeId, recordId: options.newId() }));
    const summary = await runXlsxImport({
      rows: names.map((name, index) => ({
        sheetRow: index,
        record: {
          ref: refs[index],
          fields: [{ fieldId: nameFieldId, result: { state: "value", value: { kind: "text", value: name } } }],
          assignedUsers: [],
          memberUsers: [],
          relationships: [],
        },
        links: [],
        issues: [],
        notes: [],
        skipped: null,
      })),
      mode: "create",
      typeId,
      schemaRevision: options.schemaRevision,
      sessionKey: `${options.sessionKey}:${typeId}`,
      now: options.now,
      importRecords: options.importRecords,
      describeIssue: () => "",
      onProgress: (processed) => options.onProgress?.(finished + processed),
      stopped,
    });
    stopped = summary.stopped;
    finished += names.length;
    created.set(typeId, summary.created);
    const reasons = new Map(summary.failed.map((failure) => [failure.sheetRow, failure.reasons.join(" ")]));
    const added = names.flatMap((name, index) =>
      reasons.has(index) ? [] : [[matchOptionKey(name), refs[index]] as const],
    );
    const refused = [...reasons].map(([index, reason]) => [matchOptionKey(names[index]), reason] as const);
    for (const relation of options.relations) {
      const index = relations.get(relation.id);
      if (relation.targetTypeId === typeId && index)
        relations.set(relation.id, withNewRecords(index, new Map(added), new Map(refused)));
    }
  }
  return { lookups: { ...options.lookups, relations }, created, ...(stopped === undefined ? {} : { stopped }) };
}
