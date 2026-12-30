import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { IncomingWebhookRepo } from "./incoming-webhook.repo";
import type { GetIncomingWebhookDeliveriesData, IncomingWebhookDeliveries } from "./incoming-webhook.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { Resource } from "@/generated/prisma";

import { readIncomingWebhookDeliveries } from "./incoming-webhook-deliveries";
import { GetIncomingWebhookDeliveriesSchema, IncomingWebhookDeliveriesSchema } from "./incoming-webhook.schema";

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
  invoke(data: GetIncomingWebhookDeliveriesData): Validated<IncomingWebhookDeliveries> {
    return readIncomingWebhookDeliveries(this.repo, this.policy, data.id, data.limit);
  }
}
