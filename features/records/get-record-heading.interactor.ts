import type { RecordRepo } from "./record.repo";
import type { RecordAccessPolicy } from "./record-access";
import type { CalculatedValue, RecordRef } from "./record-model.schema";
import type { Validated } from "@/core/validation/validation.utils";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { Validate } from "@/core/decorators/validate.decorator";
import { failAuthorization, failNotFound } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { recordDto } from "./record-dto";
import { RecordRefSchema } from "./record-model.schema";

export type RecordHeading = {
  title: CalculatedValue | undefined;
  label: string;
  pluralLabel: string;
};

@AllowInDemoMode
@TenantInteractor()
export class GetRecordHeadingInteractor extends AuthenticatedInteractor<RecordRef, RecordHeading> {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
  ) {
    super();
  }

  @Validate(RecordRefSchema)
  async invoke(ref: RecordRef): Validated<RecordHeading> {
    return runInTransaction(
      async (): Validated<RecordHeading> => {
        const [model, policy, record] = await Promise.all([
          this.records.getModel(),
          this.policy.load(),
          this.records.getRecordCompanyWide(ref),
        ]);
        const type = model.types.find((candidate) => candidate.id === ref.typeId && !candidate.archived);
        if (!record || !type) return failNotFound(CustomErrorCode.recordNotFound);
        if (!(await policy.canRead(record))) return failAuthorization(CustomErrorCode.permissionDenied);
        const access = policy.access(
          model.types.filter((candidate) => !candidate.archived).map((candidate) => candidate.id),
        );
        const visible = await this.records.getVisibleFields(ref, model, access);
        const { fields } = recordDto(
          record,
          model,
          visible,
          policy.memberScope,
          type.primaryFieldId ? [type.primaryFieldId] : [],
        );
        return {
          ok: true as const,
          data: { title: fields[0]?.result, label: type.label, pluralLabel: type.pluralLabel },
        };
      },
      { readOnly: true },
    ).catch(unwoundFailure);
  }
}
