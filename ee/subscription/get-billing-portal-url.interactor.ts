import type { SubscriptionService } from "./subscription.service";
import type { GetBillingPortalUrlRepo } from "./get-billing-portal-url.repo";
import type { Validated } from "@/core/validation/validation.utils";

import { Resource, SubscriptionPlan } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class GetBillingPortalUrlInteractor extends AuthenticatedInteractor<void, { url: string }> {
  constructor(
    private repo: GetBillingPortalUrlRepo,
    private billing: Pick<SubscriptionService, "getBillingPortalUrlOrThrowUnscoped">,
  ) {
    super();
  }

  async invoke(): Validated<{ url: string }> {
    const subscription = await this.repo.getSubscriptionOrThrow();

    if (subscription.plan === SubscriptionPlan.enterprise || !subscription.lemonSqueezyId)
      return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    const url = await this.billing.getBillingPortalUrlOrThrowUnscoped(subscription.lemonSqueezyId);
    if (!url) return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    return { ok: true, data: { url } };
  }
}
