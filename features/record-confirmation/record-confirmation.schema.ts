import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { RecordFieldSchema } from "@/features/records/record-model.schema";

export const RECORD_CONFIRMATION_RULE_LIMIT = 50;
export const PASSKEYS_BEFORE_A_RULE = 2;

export const RecordConfirmationRuleSchema = z
  .object({
    id: z.uuid(),
    typeId: z.uuid(),
    fieldId: z.uuid(),
    optionId: z.string(),
  })
  .strict();
export type RecordConfirmationRule = Data<typeof RecordConfirmationRuleSchema>;

const ConfirmableFieldSchema = RecordFieldSchema.pick({ id: true, label: true, multiple: true, archived: true })
  .extend({ options: z.array(RecordFieldSchema.shape.options.element.pick({ id: true, label: true, color: true })) })
  .strict();

const ConfirmableListSchema = z
  .object({ id: z.uuid(), label: z.string(), fields: z.array(ConfirmableFieldSchema) })
  .strict();
export type ConfirmableList = Data<typeof ConfirmableListSchema>;

export const RecordConfirmationSettingsSchema = z
  .object({ rules: z.array(RecordConfirmationRuleSchema), lists: z.array(ConfirmableListSchema) })
  .strict();
export type RecordConfirmationSettings = Data<typeof RecordConfirmationSettingsSchema>;

export const AddRecordConfirmationRuleSchema = RecordConfirmationRuleSchema.omit({ id: true });
export type AddRecordConfirmationRuleData = Data<typeof AddRecordConfirmationRuleSchema>;

export const RemoveRecordConfirmationRuleSchema = RecordConfirmationRuleSchema.pick({ id: true });
export type RemoveRecordConfirmationRuleData = Data<typeof RemoveRecordConfirmationRuleSchema>;
