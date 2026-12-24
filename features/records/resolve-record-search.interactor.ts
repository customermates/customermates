import type { RecordRepo } from "./record.repo";
import type { RecordAccessPolicy } from "./record-access";
import type { RecordSearchHit } from "./record-search.schema";
import type { Validated } from "@/core/validation/validation.utils";
import { recordSearchHit } from "./search-records.interactor";
import { recordReferenceKey } from "./record-reference-key";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { failAuthorization } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { ResolveRecordSearchSchema, type ResolveRecordSearchInput } from "./record-search.schema";

@AllowInDemoMode
@TenantInteractor()
export class ResolveRecordSearchInteractor extends AuthenticatedInteractor<
  ResolveRecordSearchInput,
  { results: RecordSearchHit[] }
> {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
  ) {
    super();
  }

  @Validate(ResolveRecordSearchSchema)
  async invoke(input: ResolveRecordSearchInput): Validated<{ results: RecordSearchHit[] }> {
    return runInTransaction(
      async () => {
        const [model, policy] = await Promise.all([this.records.getModel(), this.policy.load()]);
        if (!policy.actor) return failAuthorization(CustomErrorCode.permissionDenied);
        const refs = input.refs;
        const rows = await this.records.searchRecords(
          { refs },
          model,
          policy.access(model.types.filter((type) => !type.archived).map((type) => type.id)),
        );
        const positions = new Map(refs.map((ref, index) => [recordReferenceKey(ref), index]));
        rows.sort((a, b) => (positions.get(recordReferenceKey(a)) ?? 0) - (positions.get(recordReferenceKey(b)) ?? 0));
        return {
          ok: true as const,
          data: { results: rows.map((row) => recordSearchHit(row, model, policy.allowed(row.typeId, "update"))) },
        };
      },
      { readOnly: true },
    ).catch(unwoundFailure);
  }
}
