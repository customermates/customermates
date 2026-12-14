import type { OperatorRepo } from "../operator.repo";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";
import type { OperatorUserSummaryDto } from "../operator.schema";
import type { Validated } from "@/core/validation/validation.utils";

import { OperatorInteractor } from "@/core/decorators/operator-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { OPERATOR_AUDIT_ACTION, OperatorUserSummaryDtoSchema } from "../operator.schema";

@OperatorInteractor
export class GetOperatorUserSummaryInteractor {
  constructor(
    private readonly repo: OperatorRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {}

  @ValidateOutput(OperatorUserSummaryDtoSchema)
  async invoke(): Validated<OperatorUserSummaryDto> {
    const summary = await this.repo.getUserSummaryUnscoped();
    await this.audit.recordReadUnscoped({ action: OPERATOR_AUDIT_ACTION.userSummaryRead });

    return { ok: true, data: summary };
  }
}
