import { randomUUID } from "node:crypto";

import type { RecordRepo } from "./record.repo";
import type { RecordAccess, RecordAccessPolicy } from "./record-access";
import type { RecordOperationCause } from "./record-event.schema";
import type { RecordModel } from "./record-model.schema";
import type { MutateRecordInput, RecordMutation, RecordOperationResult } from "./record-query.schema";
import type { RecordConfirmationService } from "@/features/record-confirmation/record-confirmation.service";
import type { Validated } from "@/core/validation/validation.utils";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { INTERACTIVE_COMPANY_LOCK_WAIT_MS, runInTransaction } from "@/core/decorators/transaction-runner";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { failAuthorization, failConflict } from "@/core/validation/interactor-failure-server";
import { failureUnwindCause } from "@/core/validation/failure-unwind";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { MutateRecordSchema, RecordOperationResultSchema } from "./record-query.schema";
import type { RecordWriteService } from "./record-write.service";
import type { RecordTrashService } from "./record-trash.service";
import { RecordJournal } from "./record-journal";
import { recordCauseBy } from "./record-event-cause";
import { recordRequestHash } from "./record-request-hash";
import type { RecordIdentityInput } from "./record-identity.schema";
import * as ErrorReporter from "@/core/observability/server";

@TenantInteractor()
export class MutateRecordInteractor extends AuthenticatedInteractor<MutateRecordInput, RecordOperationResult> {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
    private writer: RecordWriteService,
    private background: Pick<BackgroundTaskService, "dispatch">,
    private trash: RecordTrashService,
    private identitiesSaved?: (companyId: string, identities: RecordIdentityInput[]) => Promise<void>,
    private confirmations?: Pick<RecordConfirmationService, "confirm" | "asksFor">,
  ) {
    super();
  }

  async asksForConfirmation(mutation: RecordMutation): Promise<boolean> {
    const { confirmations } = this;
    if (!confirmations) return false;
    try {
      return await runInTransaction(
        async () => {
          const policy = await this.policy.load();
          return confirmations.asksFor(mutation, await this.records.getModel(), () =>
            this.writer.validateAccess(mutation, policy),
          );
        },
        { lockCompany: false },
      );
    } catch (error) {
      if (!failureUnwindCause(error)) throw error;
      return false;
    }
  }

  @Validate(MutateRecordSchema)
  async invoke(input: MutateRecordInput): Validated<RecordOperationResult> {
    const hash = recordRequestHash(input);
    const result = await runInTransaction(
      async (): Validated<RecordOperationResult> => {
        const policy = await this.policy.load();
        if (!policy.actor) return failAuthorization(CustomErrorCode.permissionDenied);
        const receipt = await this.records.receipt(input.idempotencyKey, this.userId);
        if (receipt) {
          return receipt.requestHash === hash
            ? {
                ok: true,
                data: RecordOperationResultSchema.parse(receipt.result),
              }
            : failConflict(CustomErrorCode.recordIdempotencyConflict);
        }
        const state = await this.records.getState();
        if (state?.activeOperationId) return failConflict(CustomErrorCode.recordWritePaused);
        const model = await this.records.getModel();
        if (model.revision !== input.expectedRevision) return failConflict(CustomErrorCode.recordSchemaChanged);
        const journal = new RecordJournal(this.records, model);
        const cause = await this.causeOf(input, model, policy);
        const changed = await this.writer
          .withRepository(journal.repository)
          .apply(input.mutation, model, policy, undefined, {
            beforeDeletion: (refs) => journal.prepareDeletion(refs, model, this.userId, input.idempotencyKey, cause),
          });
        await journal.flush(model, this.userId, input.idempotencyKey, cause);
        const permanent =
          (input.mutation.action === "delete" || input.mutation.action === "deleteMany") && input.mutation.permanent;
        if (permanent && changed.trashBatchId) {
          const items = await this.records.getRecordTrashItemsCompanyWide({ batchId: changed.trashBatchId });
          await this.trash.purge(
            items.map((item) => item.id),
            model,
            this.userId,
            input.idempotencyKey,
            cause,
          );
        }
        const refs = [];
        for (const ref of changed.refs) {
          const row = await this.records.getRecordCompanyWide(ref);
          if (row && (await policy.canRead(row))) refs.push(ref);
        }
        const data: RecordOperationResult = {
          status: "completed",
          refs,
          schemaRevision: model.revision,
          ...(changed.trashBatchId && !permanent ? { trashBatchId: changed.trashBatchId } : {}),
          ...(changed.warnings?.length ? { warnings: changed.warnings } : {}),
        };
        await this.records.saveReceipt(input.idempotencyKey, this.userId, hash, data);
        return { ok: true, data };
      },
      { timeout: 20000, companyLockWait: INTERACTIVE_COMPANY_LOCK_WAIT_MS },
    ).catch(unwoundFailure);
    const identities =
      (input.mutation.action === "create" || input.mutation.action === "update") && input.mutation.identities;
    if (result.ok && result.data.status === "completed" && identities && identities.length && this.identitiesSaved) {
      await this.identitiesSaved(this.companyId, identities).catch((error: unknown) => {
        ErrorReporter.captureException(error, { tags: { kind: "known-avatar", companyId: this.companyId } });
      });
    }
    if (
      result.ok ||
      (input.mutation.action === "update" && input.mutation.placement) ||
      !result.error.issues.some(
        (issue) => issue.code === "custom" && issue.params?.error === CustomErrorCode.recordCalculationBudget,
      )
    )
      return result;
    return runInTransaction(async (): Validated<RecordOperationResult> => {
      const policy = await this.policy.load();
      if (!policy.actor) return failAuthorization(CustomErrorCode.permissionDenied);
      const receipt = await this.records.receipt(input.idempotencyKey, this.userId);
      if (receipt) {
        return receipt.requestHash === hash
          ? {
              ok: true,
              data: RecordOperationResultSchema.parse(receipt.result),
            }
          : failConflict(CustomErrorCode.recordIdempotencyConflict);
      }
      const state = await this.records.getState();
      if ((state?.revision ?? 0) !== input.expectedRevision) return failConflict(CustomErrorCode.recordSchemaChanged);
      if (state?.activeOperationId) return failConflict(CustomErrorCode.recordWritePaused);
      await this.writer.validateAccess(input.mutation, policy);
      const operationId = randomUUID();
      const cause = await this.causeOf(input, await this.records.getModel(), policy, operationId);
      await this.records.createOperation({
        id: operationId,
        userId: this.userId,
        kind: "mutation",
        expectedRevision: input.expectedRevision,
        request: input,
      });
      await this.records.stageRow(operationId, "context", "cause", cause);
      const data: RecordOperationResult = {
        status: "pending",
        operationId,
        schemaRevision: input.expectedRevision,
      };
      await this.records.saveReceipt(input.idempotencyKey, this.userId, hash, data);
      await this.background.dispatch("record-operation", {
        operationId,
        ownerUserId: this.userId,
      });
      return { ok: true, data };
    }).catch(unwoundFailure);
  }

  private async causeOf(
    input: MutateRecordInput,
    model: RecordModel,
    policy: RecordAccess,
    operationId?: string,
  ): Promise<RecordOperationCause> {
    const confirmation = await this.confirmations?.confirm(input.mutation, model, () =>
      this.writer.validateAccess(input.mutation, policy),
    );
    const cause = recordCauseBy(this.user, { kind: "mutation", ...(operationId ? { operationId } : {}) });
    return confirmation ? { ...cause, confirmation } : cause;
  }
}
