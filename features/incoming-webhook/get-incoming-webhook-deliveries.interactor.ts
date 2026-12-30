import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { IncomingWebhookRepo } from "./incoming-webhook.repo";
import type { GetIncomingWebhookDeliveriesData, IncomingWebhookDeliveries } from "./incoming-webhook.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { Resource } from "@/generated/prisma";

import { toIncomingDeliveryDto } from "./incoming-webhook-dto";
import { GetIncomingWebhookDeliveriesSchema, IncomingWebhookDeliveriesSchema } from "./incoming-webhook.schema";
import { findManagedIncomingWebhook } from "./managed-incoming-webhook";

@AllowInDemoMode
@TenantInteractor({ resource: Resource.api, read: "all" })
export class GetIncomingWebhookDeliveriesInteractor extends AuthenticatedInteractor<
  GetIncomingWebhookDeliveriesData,
  IncomingWebhookDeliveries
> {
  constructor(
    private repo: Pick<IncomingWebhookRepo, "findWebhook" | "listDeliveries">,
    private policy: Pick<RecordAccessPolicy, "load">,
  ) {
    super();
  }

  @Validate(GetIncomingWebhookDeliveriesSchema)
  @ValidateOutput(IncomingWebhookDeliveriesSchema)
  async invoke(data: GetIncomingWebhookDeliveriesData): Validated<IncomingWebhookDeliveries> {
    if (!(await findManagedIncomingWebhook(this.repo, this.policy, data.id, true)))
      return failNotFound(CustomErrorCode.incomingWebhookNotFound, ["id"]);
    const rows = await this.repo.listDeliveries(data.id, data.limit);
    return { ok: true as const, data: { deliveries: rows.map(toIncomingDeliveryDto) } };
  }
}
