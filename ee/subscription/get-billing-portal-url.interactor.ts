import type { SubscriptionService } from "./subscription.service";
import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";
import { Resource, SubscriptionPlan } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { UserAccessor } from "@/core/base/user-accessor";
import { Validate } from "@/core/decorators/validate.decorator";
import { failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { GetBillingPortalUrlRepo } from "./get-billing-portal-url.repo";
import { BILLING_PORTAL_PURPOSES } from "./billing-portal-purpose";

const Schema = z.object({ purpose: z.enum(BILLING_PORTAL_PURPOSES).default("manage") });
export type GetBillingPortalUrlData = Data<typeof Schema>;

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class GetBillingPortalUrlInteractor extends UserAccessor {
  constructor(
    private repo: GetBillingPortalUrlRepo,
    private billing: Pick<SubscriptionService, "getBillingPortalUrlOrThrowUnscoped">,
  ) {
    super();
  }

  @Validate(Schema)
  async invoke(
    data: GetBillingPortalUrlData = { purpose: "manage" },
  ): Promise<{ ok: true; data: { url: string } } | { ok: false; error: z.ZodError }> {
    const subscription = await this.repo.getSubscriptionOrThrow();

    if (subscription.plan === SubscriptionPlan.enterprise || !subscription.lemonSqueezyId)
      return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    const url = await this.billing.getBillingPortalUrlOrThrowUnscoped(subscription.lemonSqueezyId, data.purpose);
    if (!url) return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    return { ok: true, data: { url } };
  }
}
