import type { RecordField, RecordModel } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";
import type { StoredRecord } from "@/features/records/record.repo";

import { expect, it, vi } from "vitest";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { createMockUser } from "@/tests/helpers/mock-user";

import { confirmableChoice, confirmableLists } from "../confirmable-lists";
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

it("keeps showing the protected value of such a field, so it can be removed, but offers no new one", () => {
  expect(confirmableChoice(confirmableLists(model, policy, [rule]), rule)?.field.id).toBe(rule.fieldId);
  expect(confirmableChoice(confirmableLists(model, policy, []), rule)).toBeNull();
});
