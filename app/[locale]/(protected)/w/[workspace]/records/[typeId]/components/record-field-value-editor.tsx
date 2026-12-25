"use client";

import type { RootStore } from "@/core/stores/root.store";
import type {
  RecordFieldView,
  RecordFileSummary,
  RecordMember,
  RecordScalarInput,
} from "@/features/records/record-model.schema";

import { observer } from "mobx-react-lite";
import { toJS } from "mobx";
import { useEffect, useId } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/core/utils/cn";

import { BaseFormStore } from "@/core/base/base-form.store";
import { RecordFileUploadQueue } from "@/components/records/record-file-upload-queue";
import { AppForm } from "@/components/forms/form-context";
import { Button } from "@/components/ui/button";
import { FormFooterActions } from "@/components/forms/form-footer-actions";
import { runUserAction } from "@/core/errors/report-application-error";
import { recordInputValue, recordWriteValue } from "@/features/records/record-input-value";
import { RecordInputField } from "./record-input-field";
import { recordValueIssueMessage } from "./record-value-issue-message";

export type RecordFieldSaveOutcome = { saved: boolean; invalid?: string[] };

export class RecordFieldValueStore extends BaseFormStore<{ value: unknown }> {
  override readonly uploads = new RecordFileUploadQueue();

  constructor(
    rootStore: RootStore,
    readonly field: RecordFieldView,
    initialValue: unknown,
    private readonly save: (value: RecordScalarInput | null) => Promise<RecordFieldSaveOutcome>,
    private readonly done: () => void,
  ) {
    super(rootStore, { value: initialValue });
  }
  onSubmit = async () => this.apply(false);
  apply = async (clear: boolean) => {
    if (this.isReadOnly || this.isLoading || (this.waitsForUploads && !clear)) return;
    if (clear) this.uploads.clear();
    else if (this.uploads.unsaved) {
      if (!(await this.uploadsFinished())) return;
      if (!this.hasUnsavedChanges) return this.done();
    }
    const value = clear ? null : recordInputValue(toJS(this.form.value), this.field);
    const invalid = value && recordValueIssueMessage(this.rootStore, value, this.field);
    if (invalid) {
      this.showInvalid([invalid]);
      return;
    }
    this.setIsLoading(true);
    try {
      const outcome = await this.save(clear ? null : recordWriteValue(toJS(this.form.value), this.field));
      if (outcome.saved) {
        this.onInitOrRefresh(toJS(this.form));
        this.done();
      } else if (outcome.invalid?.length) this.showInvalid(outcome.invalid);
    } finally {
      this.setIsLoading(false);
    }
  };
  private showInvalid(errors: string[]) {
    this.setError({ errors: [], properties: { value: { errors } } });
  }
}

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
