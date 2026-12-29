import type { SubscriptionService } from "./subscription.service";
import * as ErrorReporter from "@/core/observability/server";
import type { FreePlanPauseService } from "./free-plan-pause.service";
import type { DeleteAccountsForPlanInteractor } from "@/ee/messaging/connect/delete-accounts-for-plan.interactor";
import type { Validated } from "@/core/validation/validation.utils";

import { Resource, SubscriptionPlan } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { RefreshSubscriptionRepo } from "./refresh-subscription.repo";
import { awaitsStripeBinding } from "./lemon-squeezy-migration";
import { isStripeSubscriptionId } from "./stripe-subscription";

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class RefreshSubscriptionInteractor extends AuthenticatedInteractor<void, null> {
  constructor(
    private repo: RefreshSubscriptionRepo,
    private subscriptionService: SubscriptionService,
    private deleteAccountsForPlan: DeleteAccountsForPlanInteractor,
    private freePlan: Pick<FreePlanPauseService, "syncUnscoped">,
  ) {
    super();
  }

  async invoke(): Validated<null> {
    const subscription = await this.repo.getSubscriptionOrThrow();

    if (subscription.plan === SubscriptionPlan.enterprise) return { ok: true as const, data: null };
    if (!subscription.lemonSqueezyId) return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    const workspace = {
      companyId: this.companyId,
      plan: subscription.plan,
      lemonSqueezyId: subscription.lemonSqueezyId,
    };
    const provider = isStripeSubscriptionId(subscription.lemonSqueezyId)
      ? null
      : await this.subscriptionService.getSubscriptionOrThrowUnscoped(subscription.lemonSqueezyId);
    if (provider && awaitsStripeBinding(subscription, provider.data.attributes.status))
      return { ok: true as const, data: null };

    const synced = provider
      ? await this.subscriptionService.syncSubscription(workspace, provider)
      : await this.subscriptionService.syncStripeSubscriptionUnscoped(workspace);
    if (!synced) return { ok: true as const, data: null };

    if (synced.changedPlan)
      await this.deleteAccountsForPlan.invoke({ companyId: synced.companyId, plan: synced.changedPlan });
    await this.freePlan.syncUnscoped(synced.companyId).catch((error: unknown) => {
      ErrorReporter.captureException(error, { tags: { kind: "free-plan-pause-sync", companyId: synced.companyId } });
    });

    return { ok: true as const, data: null };
  }
}
