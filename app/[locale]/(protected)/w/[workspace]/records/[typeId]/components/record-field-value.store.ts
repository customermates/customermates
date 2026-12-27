import type { RootStore } from "@/core/stores/root.store";
import type {
  RecordFieldView,
  RecordMember,
  RecordScalar,
  RecordScalarInput,
} from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";
import type { KnownMember } from "./record-input-field";

import equal from "fast-deep-equal/es6";
import { action, makeObservable, observable, runInAction, toJS } from "mobx";

import { BaseFormStore } from "@/core/base/base-form.store";
import { RecordFileUploadQueue } from "@/components/records/record-file-upload-queue";
import { recordDraftValue, recordInputValue, recordWriteValue } from "@/features/records/record-input-value";
import { sameRecordScalar } from "@/features/records/record-value-equality";
import { recordValueIssueMessage } from "./record-value-issue-message";

export type RecordFieldSaveOutcome = { saved: boolean; invalid?: string[] };

type ChangedValue = { row: RecordRow; mine: RecordScalar | null; current: RecordScalar | null };
type ValueChoice = "mine" | "current" | null;

export class RecordFieldValueStore extends BaseFormStore<{ value: unknown }> {
  override readonly uploads = new RecordFileUploadQueue();
  changedValue: ChangedValue | null = null;
  asksWhichValue = false;
  chosenMembers: RecordMember[] = [];
  private sent: { value: unknown } | null = null;
  private knownValues: { value: RecordScalar | null }[];
  private valueChosen: ((choice: ValueChoice) => void) | null = null;

  constructor(
    rootStore: RootStore,
    readonly field: RecordFieldView,
    initialValue: unknown,
    private readonly save: (value: RecordScalarInput | null) => Promise<RecordFieldSaveOutcome>,
    private readonly done: () => void,
    private readonly rowChangedByOthers: () => RecordRow | null = () => null,
  ) {
    super(rootStore, { value: initialValue });
    this.knownValues = [{ value: recordInputValue(initialValue, field) }];
    makeObservable<this, "sent" | "setSent" | "askWhichValue">(this, {
      changedValue: observable.ref,
      asksWhichValue: observable,
      sent: observable.ref,
      setSent: action,
      askWhichValue: action,
      chooseValue: action,
    });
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
      for (let changed = this.changedByOthers(value); changed; changed = this.changedByOthers(value)) {
        const choice = await this.askWhichValue(changed);
        if (choice === "current") {
          this.setSent(null);
          this.resetForm();
          this.done();
        }
        if (choice !== "mine") return;
        this.knownValues.push({ value: changed.current });
      }
      const own = { value };
      this.knownValues.push(own);
      const outcome = await this.save(clear ? null : recordWriteValue(sent.value, this.field));
      if (outcome.saved) this.knownValues = this.knownValues.slice(Math.max(this.knownValues.indexOf(own), 0));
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
  keepChosenMembers = (chosen: { data?: KnownMember }[]) => {
    this.chosenMembers = chosen.flatMap(({ data }) => (data ? [{ ...data, avatarUrl: data.avatarUrl ?? null }] : []));
  };
  chooseValue = (choice: ValueChoice) => {
    this.asksWhichValue = false;
    this.valueChosen?.(choice);
    this.valueChosen = null;
  };
  private askWhichValue = (changed: ChangedValue) =>
    new Promise<ValueChoice>((resolve) => {
      this.changedValue = changed;
      this.asksWhichValue = true;
      this.valueChosen = resolve;
    });
  private changedByOthers(mine: RecordScalar | null): ChangedValue | null {
    const row = this.rowChangedByOthers();
    if (!row) return null;
    const result = row.fields.find(({ fieldId }) => fieldId === this.field.id)?.result;
    const stored = result?.state === "value" ? result.value : null;
    const current = recordInputValue(recordDraftValue(stored, this.field), this.field);
    const isKnown = [{ value: mine }, ...this.knownValues].some(({ value }) => sameRecordScalar(value, current));
    return isKnown ? null : { row, mine, current };
  }
  private setSent = (sent: { value: unknown } | null) => {
    this.sent = sent;
  };
  private showInvalid(errors: string[]) {
    this.setError({ errors: [], properties: { value: { errors } } });
  }
}
