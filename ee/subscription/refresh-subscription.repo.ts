import type { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

export abstract class RefreshSubscriptionRepo {
  abstract getSubscriptionOrThrow(): Promise<{
    lemonSqueezyId: string | null;
    plan: SubscriptionPlan;
    status: SubscriptionStatus;
    currentPeriodEnd: Date | null;
  }>;
}
