import type { OperatorRiskSummaryDto } from "../operator-lists.schema";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";
import type { GetOperatorRiskSummaryRepo } from "./get-operator-risk-summary.repo";
import type { Validated } from "@/core/validation/validation.utils";

import { OperatorInteractor } from "@/core/decorators/operator-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { OperatorRiskSummaryDtoSchema } from "../operator-lists.schema";
import { OPERATOR_AUDIT_ACTION } from "../operator.schema";

@OperatorInteractor
export class GetOperatorRiskSummaryInteractor {
  constructor(
    private readonly repo: GetOperatorRiskSummaryRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {}

  @ValidateOutput(OperatorRiskSummaryDtoSchema)
  async invoke(): Validated<OperatorRiskSummaryDto> {
    const summary = await this.repo.getRiskSummaryUnscoped();
    await this.audit.recordReadUnscoped({ action: OPERATOR_AUDIT_ACTION.riskSummaryRead });

    return { ok: true, data: summary };
  }
}
