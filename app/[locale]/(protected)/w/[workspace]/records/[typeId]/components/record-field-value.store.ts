import type { RootStore } from "@/core/stores/root.store";
import type { RecordFieldView, RecordScalarInput } from "@/features/records/record-model.schema";

import equal from "fast-deep-equal/es6";
import { action, makeObservable, observable, runInAction, toJS } from "mobx";

import { BaseFormStore } from "@/core/base/base-form.store";
import { RecordFileUploadQueue } from "@/components/records/record-file-upload-queue";
import { recordInputValue, recordWriteValue } from "@/features/records/record-input-value";
import { recordValueIssueMessage } from "./record-value-issue-message";

export type RecordFieldSaveOutcome = { saved: boolean; invalid?: string[] };

export class RecordFieldValueStore extends BaseFormStore<{ value: unknown }> {
  override readonly uploads = new RecordFileUploadQueue();
  private sent: { value: unknown } | null = null;

  constructor(
    rootStore: RootStore,
    readonly field: RecordFieldView,
    initialValue: unknown,
    private readonly save: (value: RecordScalarInput | null) => Promise<RecordFieldSaveOutcome>,
    private readonly done: () => void,
  ) {
    super(rootStore, { value: initialValue });
    makeObservable<this, "sent" | "setSent">(this, { sent: observable.ref, setSent: action });
  }
  override get hasUnsavedChanges(): boolean {
    return super.hasUnsavedChanges || this.sent !== null;
  }
  onSubmit = async () => this.apply(false);
  apply = async (clear: boolean) => {
    if (this.isReadOnly || this.isLoading || (this.waitsForUploads && !clear)) return;
    if (clear) this.uploads.clear();
    else if (this.uploads.unsaved) {
      if (!(await this.uploadsFinished())) return;
      if (!this.hasUnsavedChanges) return this.done();
    }
    if (!clear && equal(toJS(this.form), this.sent)) {
      this.setIsLoading(true);
      return;
    }
    const value = clear ? null : recordInputValue(toJS(this.form.value), this.field);
    const invalid = value && recordValueIssueMessage(this.rootStore, value, this.field);
    if (invalid) {
      this.showInvalid([invalid]);
      return;
    }
    const sent = toJS(this.form);
    this.setSent(sent);
    this.setIsLoading(true);
    try {
      const outcome = await this.save(clear ? null : recordWriteValue(sent.value, this.field));
      if (!outcome.saved) {
        if (outcome.invalid?.length && equal(toJS(this.form), sent)) this.showInvalid(outcome.invalid);
      } else if (this.sent === sent && this.isLoading) {
        this.setSent(null);
        this.onInitOrRefresh(sent);
        this.done();
      } else runInAction(() => (this.savedState = sent));
    } finally {
      if (this.sent === sent) {
        this.setSent(null);
        this.setIsLoading(false);
      }
    }
  };
  reopen = () => this.setIsLoading(false);
  private setSent = (sent: { value: unknown } | null) => {
    this.sent = sent;
  };
  private showInvalid(errors: string[]) {
    this.setError({ errors: [], properties: { value: { errors } } });
  }
}
