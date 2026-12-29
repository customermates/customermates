import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordRepo } from "@/features/records/record.repo";
import type { GetIncomingWebhookFieldsData, IncomingWebhookFields } from "./incoming-webhook.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { Resource } from "@/generated/prisma";

import { readIncomingWebhookFields } from "./incoming-webhook-fields";
import { GetIncomingWebhookFieldsSchema, IncomingWebhookFieldsSchema } from "./incoming-webhook.schema";

@AllowInDemoMode
@TenantInteractor({ resource: Resource.api, read: "all" })
export class GetIncomingWebhookFieldsInteractor extends AuthenticatedInteractor<
  GetIncomingWebhookFieldsData,
  IncomingWebhookFields
> {
  constructor(
    private records: Pick<RecordRepo, "getModel">,
    private policy: Pick<RecordAccessPolicy, "load">,
  ) {
    super();
  }

  @Validate(GetIncomingWebhookFieldsSchema)
  @ValidateOutput(IncomingWebhookFieldsSchema)
  invoke(data: GetIncomingWebhookFieldsData): Validated<IncomingWebhookFields> {
    return readIncomingWebhookFields(this.records, this.policy, data.typeId);
  }
}
