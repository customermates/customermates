"use client";

import type { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import { useTranslations } from "next-intl";

import { SUBSCRIPTION_STATUS_COLOR_MAP } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/subscription-panel";
import { AppChip } from "@/components/chip/app-chip";

export function OperatorPlanCell({ plan }: { plan: SubscriptionPlan | null }) {
  const t = useTranslations();

  if (!plan) return <span className="text-sm text-muted-foreground">{t("OperatorUsers.values.noSubscription")}</span>;

  return (
    <AppChip size="sm" variant="secondary">
      {t(`Subscription.planNames.${plan}`)}
    </AppChip>
  );
}

export function OperatorSubscriptionStatusCell({ status }: { status: SubscriptionStatus | null }) {
  const t = useTranslations();

  if (!status) return <span className="text-sm text-muted-foreground">{t("OperatorUsers.values.noSubscription")}</span>;

  return (
    <AppChip size="sm" variant={SUBSCRIPTION_STATUS_COLOR_MAP[status]}>
      {t(`Subscription.status.${status}`)}
    </AppChip>
  );
}
