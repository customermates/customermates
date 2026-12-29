import type { SubscriptionMoveRoute } from "@/constants/legal-documents";
import type { Subscription } from "@/generated/prisma";
import type { LegalAuditRecord } from "./legal-audit.schema";

import { SUBSCRIPTION_MOVE } from "@/constants/legal-documents";
import { hasLiveSubscription } from "@/ee/subscription/entitlements";
import { isStripeSubscriptionId } from "@/ee/subscription/stripe-subscription";
import { DomainEvent } from "@/features/event/domain-events";

type BoundSubscription = Pick<Subscription, "lemonSqueezyId" | "status">;

export type PendingSubscriptionMove = { route: SubscriptionMoveRoute; subscriptionId: string };

export function missingAcceptanceLocks(): boolean {
  return SUBSCRIPTION_MOVE === null;
}

export function pendingSubscriptionMove(
  records: LegalAuditRecord[],
  companyId: string,
  subscription: BoundSubscription,
): PendingSubscriptionMove | null {
  if (!SUBSCRIPTION_MOVE || !hasLiveSubscription(subscription)) return null;

  const { lemonSqueezyId: subscriptionId } = subscription;
  if (isStripeSubscriptionId(subscriptionId)) return null;

  const { route, termsVersion } = SUBSCRIPTION_MOVE;
  const accepted = records.some(
    (record) =>
      record.event === DomainEvent.LEGAL_DOCUMENTS_ACCEPTED &&
      record.entityId === companyId &&
      record.payload?.movedSubscriptionId === subscriptionId &&
      record.payload.versions.terms >= termsVersion,
  );
  return accepted ? null : { route, subscriptionId };
}
