import type { AddRecordConfirmationRuleData, RecordConfirmationRule } from "./record-confirmation.schema";

export abstract class RecordConfirmationRepo {
  abstract findConfirmationRules(): Promise<RecordConfirmationRule[]>;
  abstract addConfirmationRule(rule: AddRecordConfirmationRuleData): Promise<RecordConfirmationRule | null>;
  abstract removeConfirmationRule(id: string): Promise<RecordConfirmationRule | null>;
}
