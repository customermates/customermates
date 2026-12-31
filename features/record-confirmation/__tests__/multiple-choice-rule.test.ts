import type { RecordHistorySnapshot } from "@/features/records/record-event.schema";
import type { RecordField, RecordModel } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";
import type { StoredRecord } from "@/features/records/record.repo";

import { expect, it, vi } from "vitest";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { recordEventChanges } from "@/features/records/record-journal";
import { createMockUser } from "@/tests/helpers/mock-user";

import { confirmableChoice, confirmableLists, offeredLists } from "../confirmable-lists";
import { RecordConfirmationService } from "../record-confirmation.service";

const user = createMockUser();
const id = (key: string) => presetId(user.companyId, key);
const rule = { id: id("rule"), typeId: id("deal"), fieldId: id("deal.stage"), optionId: id("deal.stage.won") };
const policy = { canReadType: () => true };

const preset = createCrmPreset(user.companyId);
const model: RecordModel = {
  ...preset,
  fields: preset.fields.map((field): RecordField => (field.id === rule.fieldId ? { ...field, multiple: true } : field)),
};

function confirm(stored: string[], chosen: string[]) {
  const row = {
    typeId: rule.typeId,
    values: [{ fieldId: rule.fieldId, state: "value", textListValue: stored }],
  } as unknown as StoredRecord;
  const service = new RecordConfirmationService(
    { findConfirmationRules: () => Promise.resolve([rule]) },
    { getRecordsCompanyWide: () => Promise.resolve([row]) },
    { findConfirmation: () => Promise.resolve(null) },
    { getInteractiveSession: () => Promise.resolve(null) },
  );
  const mutation: RecordMutation = {
    action: "update",
    ref: { typeId: rule.typeId, recordId: id("record") },
    expectedVersion: 1,
    fields: [{ fieldId: rule.fieldId, value: { kind: "selectList", value: chosen } }],
  };
  return runWithTenant(user, () => service.confirm(mutation, model, vi.fn().mockResolvedValue(undefined)));
}

it("still asks after the field was changed to take several choices, and only when the value is added", async () => {
  const other = id("deal.stage.new");

  await expect(confirm([other], [other, rule.optionId])).rejects.toThrow();
  await expect(confirm([other, rule.optionId], [rule.optionId])).resolves.toBeUndefined();
  await expect(confirm([], [other])).resolves.toBeUndefined();
});

it("marks the change that added the protected value, and none that already had it or left it out", () => {
  const other = id("deal.stage.new");
  const ref = { typeId: rule.typeId, recordId: id("record") };
  const by = { at: "2026-12-30T09:00:00.000Z", userId: user.id, passkeyId: id("passkey") };
  const holding = (version: number, value: string[]): RecordHistorySnapshot => ({
    version,
    assignedUserIds: [],
    identities: [],
    values: [
      {
        fieldId: rule.fieldId,
        label: "Stage",
        valueType: "select",
        options: [],
        value: { state: "value", value: { kind: "selectList", value } },
        sources: [],
        publications: [],
        publishedSummary: false,
        dependencyHash: "same",
      },
    ],
  });
  const markOf = (before: string[], after: string[]) =>
    recordEventChanges(
      { ref, before: holding(1, before), links: [] },
      holding(2, after),
      model,
      { kind: "mutation" },
      { ...by, choices: [{ fieldId: rule.fieldId, optionId: rule.optionId }] },
    )?.payload.confirmation;

  expect(markOf([other], [other, rule.optionId])).toEqual({ ...by, fieldIds: [rule.fieldId] });
  expect(markOf([rule.optionId], [other, rule.optionId])).toBeUndefined();
  expect(markOf([], [other])).toBeUndefined();
});

it("keeps showing the protected value of such a field, so it can be removed, but offers no new one", () => {
  const lists = confirmableLists(model, policy, [rule]);
  expect(confirmableChoice(lists, rule)?.field.id).toBe(rule.fieldId);
  expect(offeredLists(lists).flatMap((list) => list.fields.map((field) => field.id))).not.toContain(rule.fieldId);
  expect(confirmableChoice(confirmableLists(model, policy, []), rule)).toBeNull();
});
