import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type {
  AddRecordConfirmationRuleData,
  ConfirmableList,
  RecordConfirmationRule,
} from "@/features/record-confirmation/record-confirmation.schema";

import { computed, makeObservable, toJS } from "mobx";
import { z } from "zod";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { Resource } from "@/generated/prisma";

import { addRecordConfirmationRuleAction } from "../../actions";

const EMPTY_RULE: AddRecordConfirmationRuleData = { typeId: "", fieldId: "", optionId: "" };
const CHOICES = ["typeId", "fieldId", "optionId"] as const;

export class RecordConfirmationModalStore extends BaseModalStore<AddRecordConfirmationRuleData> {
  constructor(
    rootStore: RootStore,
    private readonly lists: ConfirmableList[],
    private readonly onAdded: (rule: RecordConfirmationRule) => void,
  ) {
    super(rootStore, EMPTY_RULE, Resource.company, { register: false });
    makeObservable(this, { fields: computed, options: computed });
  }

  protected override get manageAction() {
    return "update" as const;
  }

  protected override afterChange(): void {
    if (this.error) this.setError(undefined);
  }

  get fields() {
    return this.lists.find((list) => list.id === this.form.typeId)?.fields ?? [];
  }

  get options() {
    return this.fields.find((field) => field.id === this.form.fieldId)?.options ?? [];
  }

  add = () => {
    this.openWith(EMPTY_RULE);
  };

  chooseList = (typeId: string) => {
    this.onChange("typeId", typeId);
    this.chooseField(this.fields.length === 1 ? this.fields[0].id : "");
  };

  chooseField = (fieldId: string) => {
    this.onChange("fieldId", fieldId);
    this.onChange("optionId", "");
  };

  onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (this.isDisabled) return;

    const missing = CHOICES.find((id) => !this.form[id]);
    if (missing) {
      const blank = { code: "custom" as const, path: [missing], message: this.t("Common.errors.mustNotBeBlank") };
      this.setError(z.treeifyError(new z.ZodError([blank])) as RecordConfirmationModalStore["error"]);
      return;
    }

    this.setError(undefined);
    this.setIsLoading(true);
    try {
      const result = await addRecordConfirmationRuleAction(toJS(this.form));
      if (!result.ok) {
        this.setError(result.error);
        return;
      }

      this.onAdded(result.data);
      this.toastSuccess("RecordConfirmation.added");
      this.close();
    } finally {
      this.setIsLoading(false);
    }
  };
}
