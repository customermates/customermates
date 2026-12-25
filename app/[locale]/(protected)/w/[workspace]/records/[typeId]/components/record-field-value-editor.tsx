"use client";

import type { RecordFieldView, RecordFileSummary, RecordMember } from "@/features/records/record-model.schema";
import type { RecordFieldValueStore } from "./record-field-value.store";

import { observer } from "mobx-react-lite";
import { useEffect, useId } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/core/utils/cn";

import { AppForm } from "@/components/forms/form-context";
import { Button } from "@/components/ui/button";
import { FormFooterActions } from "@/components/forms/form-footer-actions";
import { runUserAction } from "@/core/errors/report-application-error";
import { RecordInputField } from "./record-input-field";

const FLUSH_VALUE_TYPES: RecordFieldView["valueType"][] = [
  "richText",
  "select",
  "member",
  "date",
  "dateTime",
  "dateRange",
  "dateTimeRange",
];

export function editsFlush(field: Pick<RecordFieldView, "valueType" | "multiple">) {
  return FLUSH_VALUE_TYPES.includes(field.valueType) || (field.multiple && field.valueType !== "channels");
}

export const RecordFieldValueEditor = observer(function RecordFieldValueEditor({
  store,
  busy = false,
  saveOnDatePick = false,
  label = store.field.label,
  members,
  files,
  onCancel,
}: {
  store: RecordFieldValueStore;
  busy?: boolean;
  members?: RecordMember[];
  files?: RecordFileSummary[];
  saveOnDatePick?: boolean;
  label?: string | null;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const value = store.form.value;
  const inputId = useId();
  const flush = label === null && editsFlush(store.field);
  const multilineText = store.field.valueType === "text";
  useEffect(() => () => store.uploads.clear(), [store]);
  return (
    <AppForm store={store}>
      <div
        className={cn(!flush && "space-y-3")}
        role="presentation"
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          if (!multilineText || !(event.target instanceof HTMLTextAreaElement)) return;
          event.preventDefault();
          runUserAction(() => store.apply(false));
        }}
      >
        {label === null && (
          <label className="sr-only" htmlFor={inputId}>
            {store.field.label}
          </label>
        )}

        <RecordInputField
          field={store.field}
          files={files}
          flush={flush}
          id="value"
          inputId={inputId}
          label={label}
          members={members}
          multilineText={multilineText}
          onDatePicked={saveOnDatePick && !flush ? () => runUserAction(() => store.apply(false)) : undefined}
          onMembersChosen={store.keepChosenMembers}
        />

        <div className={cn("flex items-center gap-2", flush && "border-t p-3")}>
          <Button
            disabled={store.field.required || store.isLoading || busy}
            size="sm"
            type="button"
            variant="secondary"
            onClick={() => runUserAction(() => store.apply(true))}
          >
            {t("MassActions.clearField")}
          </Button>

          <div className="grow" />

          <FormFooterActions
            dirty={Boolean(store.uploads.unsaved) || (store.hasUnsavedChanges && value !== undefined && value !== "")}
            placement="overlay"
            saving={store.isLoading || busy}
            store={store}
            onCancel={onCancel}
            onSave={() => store.apply(false)}
          />
        </div>
      </div>
    </AppForm>
  );
});
