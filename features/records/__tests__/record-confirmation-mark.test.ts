import type { RecordModel } from "../record-model.schema";
import type { RecordRepo } from "../record.repo";

import { expect, it } from "vitest";

import { changedFieldsOf } from "@/ee/routines/routine-event-filter";

import { RecordDeliveryEnvelopeSchema } from "../record-delivery.schema";
import { splitRecordCause } from "../record-event-cause";
import {
  RecordEventPayloadSchema,
  RecordHistoryChangesSchema,
  RecordOperationCauseSchema,
} from "../record-event.schema";
import { RecordHistoryReader } from "../record-history-reader";

const ref = { typeId: crypto.randomUUID(), recordId: crypto.randomUUID() };
const fieldId = crypto.randomUUID();
const by = { at: "2026-12-30T09:00:00.000Z", userId: crypto.randomUUID(), passkeyId: crypto.randomUUID() };
const mark = { ...by, fieldIds: [fieldId] };

const value = (option: string) => ({
  fieldId,
  label: "Stage",
  valueType: "select",
  options: [],
  value: { state: "value", value: { kind: "select", value: option } },
  sources: [],
  publications: [],
  publishedSummary: false,
  dependencyHash: "a",
});

const stored = {
  ref,
  schemaRevision: 1,
  cause: { kind: "mutation" },
  beforeVersion: 1,
  afterVersion: 2,
  changedFieldIds: [fieldId],
  fields: [{ fieldId, before: value("new"), after: value("won") }],
  assignments: null,
  identities: null,
  links: [],
  confirmation: mark,
};

const model = {
  types: [{ id: ref.typeId, archived: false }],
  fields: [],
  capabilities: [],
} as unknown as RecordModel;

const policy = {
  actor: { id: crypto.randomUUID() },
  isAdmin: true,
  allowed: () => true,
  canRead: () => Promise.resolve(true),
} as never;

const reader = new RecordHistoryReader({
  getRecordCompanyWide: () => Promise.resolve({ id: ref.recordId, typeId: ref.typeId }),
  getRecordsCompanyWide: () => Promise.resolve([]),
} as unknown as RecordRepo);

it.each(["history", "delivery"] as const)("reads an event with the mark of a passkey for the %s", async (mode) => {
  const changes = await reader.redact(RecordEventPayloadSchema.parse(stored), model, policy, mode);

  expect(RecordHistoryChangesSchema.parse(changes)).toMatchObject({ ref, confirmation: mark });
});

it("reads a delivery with the mark, as a waiting routine run holds it", async () => {
  const record = await reader.redact(RecordEventPayloadSchema.parse(stored), model, policy, "delivery");
  const delivery = {
    event: "record.updated",
    id: crypto.randomUUID(),
    timestamp: by.at,
    companyId: crypto.randomUUID(),
    actorId: by.userId,
    data: { causeId: "cause", cause: stored.cause, record: { ...record, confirmation: mark } },
  };

  expect(RecordDeliveryEnvelopeSchema.safeParse(delivery).error).toBeUndefined();
  expect(changedFieldsOf(delivery)).toEqual([fieldId]);
});

it("adds no mark to an event that has none", async () => {
  const unmarked = RecordEventPayloadSchema.parse({ ...stored, confirmation: undefined });
  const changes = await reader.redact(unmarked, model, policy);

  expect(changes).not.toHaveProperty("confirmation");
});

it("finishes a waiting operation whose cause carries a confirmation, and keeps it out of the cause of its events", () => {
  const cause = RecordOperationCauseSchema.parse({
    kind: "mutation",
    confirmation: { ...by, choices: [{ fieldId, optionId: "won" }] },
  });

  expect(RecordEventPayloadSchema.shape.cause.safeParse(splitRecordCause(cause).cause).error).toBeUndefined();
});
