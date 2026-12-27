import { z } from "zod";

export const ExampleRecordsNoticeSchema = z.object({ removable: z.number().int().nonnegative() }).strict();
export type ExampleRecordsNotice = z.infer<typeof ExampleRecordsNoticeSchema>;

export const RemovedExampleRecordsSchema = z
  .object({
    removed: z.number().int().nonnegative(),
    trashBatchId: z.uuid().optional(),
    operationId: z.uuid().optional(),
  })
  .strict();
export type RemovedExampleRecords = z.infer<typeof RemovedExampleRecordsSchema>;
