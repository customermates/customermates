import type { RecordField, RecordModel } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";

import { expect, it, vi } from "vitest";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { createMockUser } from "@/tests/helpers/mock-user";

import { confirmableChoice, confirmableLists, offeredLists } from "../confirmable-lists";
import { RecordConfirmationService } from "../record-confirmation.service";

const user = createMockUser();
const id = (key: string) => presetId(user.companyId, key);
const rule = { id: id("rule"), typeId: id("deal"), fieldId: id("deal.stage"), optionId: id("deal.stage.won") };
const won = { kind: "select" as const, value: rule.optionId };

function modelWith(change: Partial<RecordField>): RecordModel {
  const preset = createCrmPreset(user.companyId);
  return {
    ...preset,
    fields: preset.fields.map(
      (field): RecordField =>
        field.id === rule.fieldId ? { ...field, behavior: { kind: "input", defaultValue: won }, ...change } : field,
    ),
  };
}

function confirm(model: RecordModel, mutation: RecordMutation) {
  const service = new RecordConfirmationService(
    { findConfirmationRules: () => Promise.resolve([rule]) },
    { getRecordsCompanyWide: () => Promise.resolve([]) },
    { findConfirmation: () => Promise.resolve(null) },
    { getInteractiveSession: () => Promise.resolve(null) },
  );
  return runWithTenant(user, () => service.confirm(mutation, model, vi.fn().mockResolvedValue(undefined)));
}

const create = (fields: Extract<RecordMutation, { action: "create" }>["fields"]): RecordMutation => ({
  action: "create",
  typeId: rule.typeId,
  fields,
});

it("asks for a new record that starts with the protected value", async () => {
  await expect(confirm(modelWith({}), create([]))).rejects.toThrow();
  await expect(confirm(modelWith({}), create([{ fieldId: rule.fieldId, value: null }]))).resolves.toBeUndefined();
});

it("asks for nothing while the field is in the trash, whose value a new record does not take", async () => {
  await expect(confirm(modelWith({ archived: true }), create([]))).resolves.toBeUndefined();
});

it("keeps showing the protected value while its field or list is in the trash, so it can be removed, but offers no new one", () => {
  const model = modelWith({});
  const trashedList = {
    ...model,
    types: model.types.map((type) => (type.id === rule.typeId ? { ...type, archived: true } : type)),
  };
  for (const trashed of [modelWith({ archived: true }), trashedList]) {
    const lists = confirmableLists(trashed, { canReadType: () => true }, [rule]);
    expect(confirmableChoice(lists, rule)?.field.id).toBe(rule.fieldId);
    expect(offeredLists(lists).flatMap((list) => list.fields.map((field) => field.id))).not.toContain(rule.fieldId);
    expect(confirmableChoice(confirmableLists(trashed, { canReadType: () => true }, []), rule)).toBeNull();
  }
});
