import type { RecordAccess } from "@/features/records/record-access";
import type { RecordField, RecordModel } from "@/features/records/record-model.schema";
import type { ConfirmableList, RecordConfirmationRule } from "./record-confirmation.schema";

function isOffered(field: Pick<RecordField, "multiple" | "archived">): boolean {
  return !field.multiple && !field.archived;
}

export function confirmableLists(
  model: RecordModel,
  policy: Pick<RecordAccess, "canReadType">,
  rules: Pick<RecordConfirmationRule, "fieldId">[],
): ConfirmableList[] {
  return model.types
    .filter((type) => policy.canReadType(type.id))
    .toSorted((left, right) => left.position - right.position)
    .map((type) => ({
      id: type.id,
      label: type.pluralLabel,
      fields: model.fields
        .filter((field) => field.typeId === type.id && field.valueType === "select" && field.behavior.kind === "input")
        .toSorted((left, right) => left.position - right.position)
        .map(({ id, label, multiple, archived, options }) => ({
          id,
          label,
          multiple,
          archived: archived || type.archived,
          options: options.map((option) => ({ id: option.id, label: option.label, color: option.color })),
        }))
        .filter(
          (field) => field.options.length > 0 && (isOffered(field) || rules.some((rule) => rule.fieldId === field.id)),
        ),
    }))
    .filter((list) => list.fields.length > 0);
}

export function offeredLists(lists: ConfirmableList[]): ConfirmableList[] {
  return lists
    .map((list) => ({ ...list, fields: list.fields.filter(isOffered) }))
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
