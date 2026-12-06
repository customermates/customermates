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

const Schema = z.object({ target: z.enum(["portal", "changePlan"]).default("portal") });
export type GetBillingPortalUrlData = Data<typeof Schema>;

/**
 * What the admin gets from Lemon Squeezy:
 * - "portal": the payer's own customer portal (card, invoices, cancelling);
 * - "changePlan": the payer's pre-signed page to switch the subscription to another plan;
 * - "paymentMethod": another admin's card-only page for this subscription;
 * - "payerOnly": another admin asked to change the plan, which only the payer can confirm.
 *
 * Lemon Squeezy's portal links sign in as the paying customer and show all of their purchases and
 * addresses, so they are only handed to the admin whose e-mail is the subscription's payer (#213).
 * Everyone else learns whom to ask instead of landing on a page without explanation.
 */
export type BillingPortalScope = "portal" | "changePlan" | "paymentMethod" | "payerOnly";

export type BillingPortalLink = {
  url: string | null;
  scope: BillingPortalScope;
  /** Masked payer e-mail shown to other admins so they know whom to ask. */
  payer: string | null;
};

function normalized(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

export function maskEmail(email: string | null | undefined): string | null {
  const value = normalized(email);
  const at = value.indexOf("@");
  if (at < 1) return null;
  return `${value[0]}•••${value.slice(at)}`;
}

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class GetBillingPortalUrlInteractor extends UserAccessor {
  constructor(
    private repo: GetBillingPortalUrlRepo,
    private lemonSqueezyService: SubscriptionService,
  ) {
    super();
  }

  @Validate(Schema)
  async invoke(
    data: GetBillingPortalUrlData = { target: "portal" },
  ): Promise<{ ok: true; data: BillingPortalLink } | { ok: false; error: z.ZodError }> {
    const subscription = await this.repo.getSubscriptionOrThrow();

    if (subscription.plan === SubscriptionPlan.enterprise || !subscription.lemonSqueezyId)
      return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    const lemonSqueezySubscription = await this.lemonSqueezyService.getSubscriptionOrThrowUnscoped(
      subscription.lemonSqueezyId,
    );
    const { user_email: payerEmail, urls } = lemonSqueezySubscription.data.attributes;
    const isPayer = normalized(payerEmail) !== "" && normalized(payerEmail) === normalized(this.user.email);
    const payer = isPayer ? null : maskEmail(payerEmail);

    if (data.target === "changePlan") {
      if (!isPayer) return { ok: true, data: { url: null, scope: "payerOnly", payer } };
      const url = urls?.customer_portal_update_subscription;
      if (!url) return failUnavailable(CustomErrorCode.billingPortalUnavailable);
      return { ok: true, data: { url, scope: "changePlan", payer } };
    }

    const url = isPayer ? urls?.customer_portal : urls?.update_payment_method;
    if (!url) return failUnavailable(CustomErrorCode.billingPortalUnavailable);

    return { ok: true, data: { url, scope: isPayer ? "portal" : "paymentMethod", payer } };
  }
}
