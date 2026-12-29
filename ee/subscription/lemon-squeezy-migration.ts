import { SUBSCRIPTION_MOVE } from "@/constants/legal-documents";
import { SubscriptionStatus } from "@/generated/prisma";

import { hasLiveSubscription } from "./entitlements";
import { isStripeSubscriptionId } from "./stripe-subscription";

export const MIGRATED_EVENT = "subscription_migrated";

export type LemonSqueezyMigrationEvent = { subscriptionId: string; stripeSubscriptionId: string | null };

const MAX_DEPTH = 2;

export function movedStripeSubscriptionId(migration: unknown, depth = 0): string | null {
  if (!migration || typeof migration !== "object" || Array.isArray(migration) || depth > MAX_DEPTH) return null;

  const entries = Object.entries(migration as Record<string, unknown>);
  const ranked = [
    ...entries.filter(([key]) => key.toLowerCase().includes("subscription")),
    ...entries.filter(([key]) => !key.toLowerCase().includes("subscription")),
  ];
  for (const [, value] of ranked) if (typeof value === "string" && isStripeSubscriptionId(value)) return value;
  for (const [, value] of ranked) {
    const nested = movedStripeSubscriptionId(value, depth + 1);
    if (nested) return nested;
  }
  return null;
}

export function awaitsStripeBinding(
  workspace: { lemonSqueezyId: string | null; status: SubscriptionStatus; currentPeriodEnd: Date | null },
  lemonSqueezyStatus: string,
  now: Date = new Date(),
): boolean {
  if (SUBSCRIPTION_MOVE?.route !== "managed" || lemonSqueezyStatus !== "expired") return false;
  if (hasLiveSubscription(workspace)) return true;

  return (
    workspace.status === SubscriptionStatus.cancelled &&
    workspace.currentPeriodEnd !== null &&
    workspace.currentPeriodEnd > now
  );
}
