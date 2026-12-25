"use client";

import type { CalculatedValue } from "@/features/records/record-model.schema";
import type { RecordFieldValueStore } from "./record-field-value.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { RecordValue } from "@/components/records/record-value";
import { formattedTextExcerpt } from "@/features/records/record-presentation";

function wholeText(result: CalculatedValue | undefined) {
  if (result?.state !== "value" || result.value.kind !== "richText") return "";
  return formattedTextExcerpt(result.value.documentJson);
}

export const RecordChangedValueDialog = observer(function RecordChangedValueDialog({
  store,
  onCloseAutoFocus,
}: {
  store: RecordFieldValueStore;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations();
  const { changedValue, field } = store;
  if (!changedValue) return null;
  const { row, mine } = changedValue;
  const files = [...(row.files ?? []), ...store.uploads.uploaded];
  const members = [...row.memberUsers, ...store.chosenMembers];
  const values: [string, CalculatedValue | undefined][] = [
    [t("RecordModel.changedValue.mine"), mine ? { state: "value", value: mine } : undefined],
    [t("RecordModel.changedValue.current"), row.fields.find(({ fieldId }) => fieldId === field.id)?.result],
  ];
  return (
    <ConfirmDialog
      alternativeLabel={t("RecordModel.changedValue.takeCurrent")}
      anchorScope="record-changed-value"
      confirmLabel={t("RecordModel.changedValue.keepMine")}
      confirmVariant="default"
      description={t("RecordModel.changedValue.description")}
      open={store.asksWhichValue}
      title={t("RecordModel.changedValue.title", { field: field.label })}
      onAlternative={() => store.chooseValue("current")}
      onCancel={() => store.chooseValue(null)}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => store.chooseValue("mine")}
    >
      <dl className="space-y-3 text-sm">
        {values.map(([label, result]) => (
          <div key={label} className="space-y-1">
            <dt className="text-muted-foreground">{label}</dt>

            <dd className="max-h-40 min-w-0 overflow-y-auto break-words">
              {wholeText(result) || <RecordValue wrap field={field} files={files} members={members} result={result} />}
            </dd>
          </div>
        ))}
      </dl>
    </ConfirmDialog>
  );
});
