import { z } from "zod";

import { RecordRefSchema } from "@/features/records/record-model.schema";

export const ACTIVITY_RELATED_RECORD_LIMIT = 3;

const ActivityRecordRefSchema = z.object({
  ref: RecordRefSchema,
  label: z.string(),
  avatarUrl: z.string().nullable(),
  icon: z.string(),
});
export type ActivityRecordRefDto = z.infer<typeof ActivityRecordRefSchema>;

export const ActivityRecordContextSchema = z.object({
  primary: ActivityRecordRefSchema.nullable(),
  related: z.array(ActivityRecordRefSchema).max(ACTIVITY_RELATED_RECORD_LIMIT),
  relatedOverflow: z.number().int().min(0),
});

export type ActivityRecordContextDto = z.infer<typeof ActivityRecordContextSchema>;
