import type { GetOperatorUsersRepo } from "./get-operator-users.repo";
import type { DataViewStateRepo } from "@/core/data-view/data-view-state.repo";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { Validated } from "@/core/validation/validation.utils";
import type { OperatorUserRowDto } from "../operator-lists.schema";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";

import { BaseGetInteractor } from "@/core/base/base-get.interactor";
import { GetQueryParamsSchema, createGetResultSchema } from "@/core/base/base-get.schema";
import { Validate } from "@/core/decorators/validate.decorator";
import { OperatorInteractor } from "@/core/decorators/operator-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { OperatorUserRowDtoSchema } from "../operator-lists.schema";
import { OPERATOR_AUDIT_ACTION } from "../operator.schema";

@OperatorInteractor
export class GetOperatorUsersInteractor extends BaseGetInteractor<OperatorUserRowDto> {
  constructor(
    repo: GetOperatorUsersRepo,
    viewStateRepo: DataViewStateRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {
    super(repo, viewStateRepo, "interactive", {
      sortDescriptor: { field: "createdAt", direction: "desc" },
      pagination: { pageSize: 25, page: 1 },
    });
  }

  @Validate(GetQueryParamsSchema)
  @ValidateOutput(createGetResultSchema(OperatorUserRowDtoSchema))
  async invoke(params: GetQueryParams = {}): Validated<GetResult<OperatorUserRowDto>> {
    const result = await super.invoke(params);
    if (result.ok) await this.audit.recordReadUnscoped({ action: OPERATOR_AUDIT_ACTION.userListRead });

    return result;
  }
}
