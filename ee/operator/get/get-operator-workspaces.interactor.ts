import type { GetOperatorWorkspacesRepo } from "./get-operator-workspaces.repo";
import type { DataViewStateRepo } from "@/core/data-view/data-view-state.repo";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { Validated } from "@/core/validation/validation.utils";
import type { OperatorWorkspaceRowDto } from "../operator-lists.schema";
import type { OperatorReadAuditRepo } from "../operator-read-audit.repo";

import { BaseGetInteractor } from "@/core/base/base-get.interactor";
import { GetQueryParamsSchema, createGetResultSchema } from "@/core/base/base-get.schema";
import { Validate } from "@/core/decorators/validate.decorator";
import { OperatorInteractor } from "@/core/decorators/operator-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { OperatorWorkspaceRowDtoSchema } from "../operator-lists.schema";
import { OPERATOR_AUDIT_ACTION } from "../operator.schema";

@OperatorInteractor
export class GetOperatorWorkspacesInteractor extends BaseGetInteractor<OperatorWorkspaceRowDto> {
  constructor(
    repo: GetOperatorWorkspacesRepo,
    viewStateRepo: DataViewStateRepo,
    private readonly audit: OperatorReadAuditRepo,
  ) {
    super(repo, viewStateRepo, "interactive", {
      sortDescriptor: { field: "createdAt", direction: "desc" },
      pagination: { pageSize: 25, page: 1 },
    });
  }

  @Validate(GetQueryParamsSchema)
  @ValidateOutput(createGetResultSchema(OperatorWorkspaceRowDtoSchema))
  async invoke(params: GetQueryParams = {}): Validated<GetResult<OperatorWorkspaceRowDto>> {
    const result = await super.invoke(params);
    if (result.ok) await this.audit.recordReadUnscoped({ action: OPERATOR_AUDIT_ACTION.workspaceListRead });

    return result;
  }
}
