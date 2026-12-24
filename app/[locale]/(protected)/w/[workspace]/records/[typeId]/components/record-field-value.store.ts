import type { RootStore } from "@/core/stores/root.store";
import type { RecordFieldView, RecordScalarInput } from "@/features/records/record-model.schema";

import { toJS } from "mobx";

import { BaseFormStore } from "@/core/base/base-form.store";
import { recordInputValue, recordWriteValue } from "@/features/records/record-input-value";
import { recordValueIssueMessage } from "./record-value-issue-message";

export type RecordFieldSaveOutcome = { saved: boolean; invalid?: string[] };

export class RecordFieldValueStore extends BaseFormStore<{ value: unknown }> {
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
    if (this.isReadOnly || this.isLoading) return;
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
