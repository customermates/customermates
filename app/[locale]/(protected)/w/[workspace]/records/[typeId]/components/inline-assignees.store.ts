import type { RecordRow } from "@/features/records/record-presentation";
import type { RecordsStore } from "./records.store";

import { toJS } from "mobx";

import { BaseFormStore } from "@/core/base/base-form.store";

export class InlineAssigneesStore extends BaseFormStore<{ assignedUserIds: string[] }> {
  constructor(
    private readonly records: RecordsStore,
    private readonly record: RecordRow,
    private readonly onDone: () => void,
  ) {
    super(records.rootStore, { assignedUserIds: [...record.assignedUserIds] });
  }
  onSubmit = async () => {
    if (this.isReadOnly || this.isLoading) return;
    this.setIsLoading(true);
    try {
      const outcome = await this.records.updateRecordAssignees(this.record, [...this.form.assignedUserIds]);
      if (outcome.saved) {
        this.onInitOrRefresh(toJS(this.form));
        this.onDone();
      } else if (outcome.invalid?.length) this.setError({ errors: outcome.invalid });
    } finally {
      this.setIsLoading(false);
    }
  };
}
