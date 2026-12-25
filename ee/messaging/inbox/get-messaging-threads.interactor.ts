import { runInTransaction } from "@/core/decorators/transaction-runner";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import type { GetMessagingThreadsRepo } from "./get-messaging-threads.repo";
import type { DataViewStateRepo } from "@/core/data-view/data-view-state.repo";
import type { QueryParamsPrecheckInteractor } from "@/core/base/query-params-precheck.interactor";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import type { MessagingThread } from "../messaging.schema";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { Validated } from "@/core/validation/validation.utils";

import { Resource } from "@/generated/prisma";

import { MessagingThreadSchema } from "../messaging.schema";

import { BaseGetInteractor } from "@/core/base/base-get.interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { GetQueryParamsSchema, createGetResultSchema } from "@/core/base/base-get.schema";

@AllowInDemoMode
@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class GetMessagingThreadsInteractor extends BaseGetInteractor<MessagingThread> {
  constructor(
    repo: GetMessagingThreadsRepo,
    viewStateRepo: DataViewStateRepo,
    mode: "interactive" | "api",
    queryParamsPrecheck: QueryParamsPrecheckInteractor,
    private entitlements: EntitlementService,
  ) {
    super(repo, viewStateRepo, mode, { pagination: { page: 1, pageSize: 25 } }, queryParamsPrecheck);
  }

  @Validate(GetQueryParamsSchema)
  @ValidateOutput(createGetResultSchema(MessagingThreadSchema))
  async invoke(params: GetQueryParams = {}): Validated<GetResult<MessagingThread>> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    return runInTransaction(() => super.invoke(params), { readOnly: true }).catch(unwoundFailure);
  }
}
