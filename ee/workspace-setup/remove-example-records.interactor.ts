import type { Validated } from "@/core/validation/validation.utils";
import type { MutateRecordInteractor } from "@/features/records/mutate-record.interactor";
import type { ExampleRecordsService } from "./example-records.service";

import { randomUUID } from "node:crypto";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { interactorFailureCodes } from "@/core/validation/validation.utils";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { RemovedExampleRecordsSchema, type RemovedExampleRecords } from "./example-record.schema";

const MAX_ATTEMPTS = 3;
const CHANGED_MEANWHILE: ReadonlySet<CustomErrorCode> = new Set([
  CustomErrorCode.recordVersionChanged,
  CustomErrorCode.recordNotFound,
  CustomErrorCode.recordSchemaChanged,
]);

@TenantInteractor()
export class RemoveExampleRecordsInteractor extends AuthenticatedInteractor<void, RemovedExampleRecords> {
  constructor(
    private examples: Pick<ExampleRecordsService, "removal">,
    private mutateRecord: Pick<MutateRecordInteractor, "invoke">,
  ) {
    super();
  }

  @ValidateOutput(RemovedExampleRecordsSchema)
  async invoke(): Validated<RemovedExampleRecords> {
    for (let attempt = 1; ; attempt += 1) {
      const result = await this.remove();
      if (result.ok || attempt === MAX_ATTEMPTS) return result;
      if (!interactorFailureCodes(result.error).some((code) => CHANGED_MEANWHILE.has(code))) return result;
    }
  }

  private async remove(): Validated<RemovedExampleRecords> {
    const planned = await runInTransaction(async () => ({ ok: true as const, data: await this.examples.removal() }), {
      readOnly: true,
    }).catch(unwoundFailure);
    if (!planned.ok) return planned;
    if (!planned.data) return { ok: true, data: { removed: 0 } };
    const { expectedRevision, targets, expectedImpactHash } = planned.data;
    const result = await this.mutateRecord.invoke({
      expectedRevision,
      idempotencyKey: randomUUID(),
      mutation: { action: "deleteMany", targets, expectedImpactHash },
    });
    if (!result.ok) return result;
    return {
      ok: true,
      data: {
        removed: targets.length,
        ...(result.data.status === "pending"
          ? { operationId: result.data.operationId }
          : { trashBatchId: result.data.trashBatchId }),
      },
    };
  }
}
