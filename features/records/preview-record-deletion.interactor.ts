import { z } from "zod";
import type { RecordRepo } from "./record.repo";
import type { RecordAccessPolicy } from "./record-access";
import type { RecordWriteService } from "./record-write.service";
import type { Validated } from "@/core/validation/validation.utils";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { failConflict } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { RecordRefSchema } from "./record-model.schema";
import { calculationSources } from "./record-calculation.service";
import { recordReferenceKey } from "./record-reference-key";
import { RecordMutationTargetsSchema } from "./record-query.schema";

const ValidatedDeletionPreviewSchema = z.union([
  z
    .object({
      ref: RecordRefSchema,
      expectedRevision: z.number().int().nonnegative(),
      expectedVersion: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      targets: RecordMutationTargetsSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
]);
export const PreviewRecordDeletionRequestSchema = z
  .object({
    ref: RecordRefSchema.optional().describe("The record to delete. Requires expectedVersion and excludes targets."),
    targets: RecordMutationTargetsSchema.optional().describe(
      "The selection for an atomic deleteMany preview. Excludes ref and expectedVersion.",
    ),
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .describe("The current data model revision, as reported with the record types and the record model."),
    expectedVersion: z.number().int().positive().optional().describe("The latest version of ref."),
  })
  .strict();
export const PreviewRecordDeletionSchema = PreviewRecordDeletionRequestSchema.transform((input, ctx) => {
  const result = ValidatedDeletionPreviewSchema.safeParse(input);
  if (!result.success) {
    result.error.issues.forEach((issue) => ctx.addIssue({ ...issue }));
    return z.NEVER;
  }
  return result.data;
});
export type PreviewRecordDeletionInput = z.infer<typeof PreviewRecordDeletionSchema>;
export const RecordDeletionPreviewSchema = z
  .object({
    ref: RecordRefSchema.optional(),
    targets: RecordMutationTargetsSchema.optional(),
    schemaRevision: z.number().int(),
    recordVersion: z.number().int().optional(),
    impactHash: z.string(),
    removedRecords: z.array(
      z
        .object({
          typeId: z.uuid(),
          label: z.string(),
          count: z.number().int(),
        })
        .strict(),
    ),
    removedLinks: z.number().int().nullable(),
    calculations: z.array(z.object({ typeId: z.uuid(), fieldId: z.uuid(), label: z.string() }).strict()),
  })
  .strict();
type RecordDeletionPreview = z.infer<typeof RecordDeletionPreviewSchema>;

@AllowInDemoMode
@TenantInteractor()
export class PreviewRecordDeletionInteractor extends AuthenticatedInteractor<
  PreviewRecordDeletionInput,
  RecordDeletionPreview
> {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
    private writer: RecordWriteService,
  ) {
    super();
  }

  @Validate(PreviewRecordDeletionSchema)
  async invoke(input: PreviewRecordDeletionInput): Validated<RecordDeletionPreview> {
    return runInTransaction(
      async () => {
        const [model, policy] = await Promise.all([this.records.getModel(), this.policy.load()]);
        if (model.revision !== input.expectedRevision) return failConflict(CustomErrorCode.recordSchemaChanged);
        const plan = await this.writer.planDeletion(
          "targets" in input
            ? { action: "deleteMany", targets: input.targets }
            : {
                action: "delete",
                ref: input.ref,
                expectedVersion: input.expectedVersion,
              },
          model,
          policy,
          5000,
        );
        const visible = new Set(plan.deleted.keys());
        const candidates = [...plan.affected].filter(([key]) => !visible.has(key)).map(([, ref]) => ref);
        for (let index = 0; index < candidates.length; index += 100) {
          for (const row of await this.records.getRecordsCompanyWide(candidates.slice(index, index + 100)))
            if (await policy.canRead(row)) visible.add(recordReferenceKey({ typeId: row.typeId, recordId: row.id }));
        }
        const deletedTypes = new Set([...plan.deleted.values()].map((record) => record.typeId));
        const calculations = new Map<string, RecordDeletionPreview["calculations"][number]>();
        let expanded = true;
        while (expanded) {
          expanded = false;
          for (const field of model.fields) {
            if (
              field.archived ||
              field.behavior.kind === "input" ||
              field.behavior.kind === "snapshot" ||
              calculations.has(field.id)
            )
              continue;
            const reads = calculationSources(field.behavior.expression, field.typeId, model).some(
              (source) =>
                (source.path.length > 0 && deletedTypes.has(source.typeId)) ||
                (source.fieldId !== null && calculations.has(source.fieldId)),
            );
            if (!reads) continue;
            calculations.set(field.id, {
              typeId: field.typeId,
              fieldId: field.id,
              label: field.label,
            });
            expanded = true;
          }
        }
        return {
          ok: true as const,
          data: {
            ...("targets" in input
              ? { targets: input.targets }
              : { ref: input.ref, recordVersion: input.expectedVersion }),
            schemaRevision: model.revision,
            impactHash: plan.impactHash,
            removedRecords: model.types.flatMap((type) => {
              const count = [...plan.deleted.values()].filter((row) => row.typeId === type.id).length;
              return count ? [{ typeId: type.id, label: type.pluralLabel, count }] : [];
            }),
            removedLinks: visible.size === plan.affected.size ? plan.links.size : null,
            calculations: [...calculations.values()].filter((field) => policy.canReadType(field.typeId)),
          },
        };
      },
      { readOnly: true, timeout: 20000 },
    ).catch(unwoundFailure);
  }
}
