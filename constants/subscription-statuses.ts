import type { SubscriptionStatus } from "@/generated/prisma";

import { type ChipColor } from "./chip-colors";

export const SUBSCRIPTION_STATUS_COLOR_MAP: Record<SubscriptionStatus, ChipColor> = {
  active: "success",
  trial: "warning",
  expired: "destructive",
  pastDue: "destructive",
  unPaid: "destructive",
  cancelled: "secondary",
};
