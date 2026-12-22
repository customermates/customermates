import type { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

export type SyncedWorkspace = {
  companyId: string;
  plan: SubscriptionPlan;
  lemonSqueezyId: string | null;
  status?: SubscriptionStatus;
};

export type SyncedSubscription = {
  companyId: string;
  changedPlan: SubscriptionPlan | null;
  active: boolean;
  becameActive: boolean;
  plan: SubscriptionPlan;
};
