"use client";

import type { CalculatedValue } from "@/features/records/record-model.schema";
import type { RecordFieldValueStore } from "./record-field-value.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { RecordValue } from "@/components/records/record-value";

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

            <dd className="line-clamp-4 min-w-0 break-words">
              <RecordValue wrap field={field} files={row.files} members={row.memberUsers} result={result} />
            </dd>
          </div>
        ))}
      </dl>
    </ConfirmDialog>
  );
});
