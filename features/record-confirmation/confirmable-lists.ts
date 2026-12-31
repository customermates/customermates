import type { RecordAccess } from "@/features/records/record-access";
import type { RecordField, RecordModel } from "@/features/records/record-model.schema";
import type { ConfirmableList, RecordConfirmationRule } from "./record-confirmation.schema";

function isConfirmable(field: RecordField, rules: Pick<RecordConfirmationRule, "fieldId">[]): boolean {
  if (field.valueType !== "select" || field.archived || field.behavior.kind !== "input") return false;
  return !field.multiple || rules.some((rule) => rule.fieldId === field.id);
}

export function confirmableLists(
  model: RecordModel,
  policy: Pick<RecordAccess, "canReadType">,
  rules: Pick<RecordConfirmationRule, "fieldId">[],
): ConfirmableList[] {
  return model.types
    .filter((type) => !type.archived && policy.canReadType(type.id))
    .toSorted((left, right) => left.position - right.position)
    .map((type) => ({
      id: type.id,
      label: type.pluralLabel,
      fields: model.fields
        .filter((field) => field.typeId === type.id && field.options.length > 0 && isConfirmable(field, rules))
        .toSorted((left, right) => left.position - right.position)
        .map(({ id, label, multiple, options }) => ({
          id,
          label,
          multiple,
          options: options.map((option) => ({ id: option.id, label: option.label, color: option.color })),
        })),
    }))
    .filter((list) => list.fields.length > 0);
}

export function offeredLists(lists: ConfirmableList[]): ConfirmableList[] {
  return lists
    .map((list) => ({ ...list, fields: list.fields.filter((field) => !field.multiple) }))
    .filter((list) => list.fields.length > 0);
}

export function confirmableChoice(
  lists: ConfirmableList[],
  { typeId, fieldId, optionId }: Omit<RecordConfirmationRule, "id">,
) {
  const list = lists.find((candidate) => candidate.id === typeId);
  const field = list?.fields.find((candidate) => candidate.id === fieldId);
  const option = field?.options.find((candidate) => candidate.id === optionId);
  return list && field && option ? { list, field, option } : null;
}

export function confirmableChoiceName(choice: ReturnType<typeof confirmableChoice>): string {
  return choice ? [choice.list.label, choice.field.label, choice.option.label].join(" · ") : "";
}
