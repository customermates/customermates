import type { OperatorRepo } from "../operator.repo";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";
import type { GetOperatorWorkspaceStatsData, OperatorWorkspaceStatsDto } from "../operator.schema";
import type { Validated } from "@/core/validation/validation.utils";

import { failConflict, failNotFound, failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { OperatorInteractor } from "@/core/decorators/operator-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import {
  GetOperatorWorkspaceStatsSchema,
  OPERATOR_AUDIT_ACTION,
  OperatorWorkspaceStatsDtoSchema,
} from "../operator.schema";

@OperatorInteractor
export class GetOperatorWorkspaceStatsInteractor {
  constructor(
    private readonly repo: OperatorRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {}

  @Validate(GetOperatorWorkspaceStatsSchema)
  @ValidateOutput(OperatorWorkspaceStatsDtoSchema)
  async invoke(data: GetOperatorWorkspaceStatsData): Validated<OperatorWorkspaceStatsDto> {
    const result = await this.repo.getWorkspaceStatsUnscoped(data);

    if (result === "connectedAccountsActive") return failConflict(CustomErrorCode.operatorConnectedAccountsActive);
    if (result === "allowanceMissing") return failConflict(CustomErrorCode.operatorAllowanceMissing);
    if (result === "trialEndRequired") return failConflict(CustomErrorCode.operatorTrialEndRequired);
    if (result === "conflict") return failConflict(CustomErrorCode.operatorConflict);
    if (result === "notFound") return failNotFound(CustomErrorCode.userNotFound);
    if (result === "unavailable") return failUnavailable(CustomErrorCode.operatorUnavailable);

    await this.audit.recordReadUnscoped({
      action: OPERATOR_AUDIT_ACTION.workspaceRead,
      targetCompanyId: result.companyId,
      reason: data.reason,
    });

    return { ok: true, data: result };
  }
}
