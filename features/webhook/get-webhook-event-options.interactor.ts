import type { Validated } from "@/core/validation/validation.utils";
import type { WebhookEvent, WebhookMemberAccessReader } from "./webhook-event-access";

import { z } from "zod";
import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { readableWebhookEvents } from "./webhook-event-access";
import { WebhookEventSchema } from "./webhook.schema";

const NoInputSchema = z.object({}).strict();
const OutputSchema = z.array(WebhookEventSchema);

@AllowInDemoMode
@TenantInteractor({ resource: Resource.api, read: "all" })
export class GetWebhookEventOptionsInteractor extends AuthenticatedInteractor<
  z.infer<typeof NoInputSchema>,
  WebhookEvent[]
> {
  constructor(private readonly access: WebhookMemberAccessReader) {
    super();
  }

  @Validate(NoInputSchema)
  @ValidateOutput(OutputSchema)
  async invoke(_data: z.infer<typeof NoInputSchema>): Validated<WebhookEvent[]> {
    const access = await this.access.readerAccess(this.companyId, this.userId);
    return { ok: true as const, data: access ? readableWebhookEvents(access) : [] };
  }
}
