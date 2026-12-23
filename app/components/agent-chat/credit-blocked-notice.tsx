"use client";

import { useTranslations } from "next-intl";

import type { AgentUsageView } from "@/ee/agent-chat/agent-usage.service";

import { useRouter } from "@/i18n/navigation";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { Button } from "@/components/ui/button";
import { settingsHref } from "@/core/navigation/settings-routes";
import { PLAN_CATALOG } from "@/core/commercial/plan-catalog";
import { nextMateUsagePlan } from "@/app/components/upsell/plan-upsell-highlights";
import { PlanUpsellNotice } from "@/app/components/upsell/plan-upsell-notice";
import { supportMailHref } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/support-mail-href";

export function CreditBlockedNotice({ usage }: { usage: AgentUsageView }) {
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  const router = useRouter();
  const reason = usage.blockedReason ?? "credits_exhausted";
  const resetAt = intlStore.formatDescriptiveShortDate(new Date(usage.resetAt));
  const contact = reason === "configuration_unavailable";
  const nextPlan = reason === "credits_exhausted" ? nextMateUsagePlan(usage.plan) : null;
  const nextMultiplier = nextPlan ? PLAN_CATALOG[nextPlan].entitlements.hostedAiUsageMultiplier : null;

  if (nextPlan && typeof nextMultiplier === "number") {
    return (
      <PlanUpsellNotice
        detail={t("Subscription.picker.hostedAiUsage", { multiplier: nextMultiplier })}
        id="mate-credits"
        plan={nextPlan}
        title={t(`AgentChat.credits.blocked.${reason}`, { resetAt })}
      />
    );
  }

  return (
    <div className="flex items-start justify-between gap-3 px-1 py-2" role="status">
      <p className="text-sm text-muted-foreground">{t(`AgentChat.credits.blocked.${reason}`, { resetAt })}</p>

      <Button
        className="shrink-0"
        size="sm"
        variant="secondary"
        onClick={() => {
          const supportHref = contact ? supportMailHref("Hosted Assistant credits") : null;
          if (supportHref) window.location.assign(supportHref);
          else router.push(settingsHref("billing"));
        }}
      >
        {contact ? t("AgentChat.credits.contact") : t("AgentChat.credits.viewPlans")}
      </Button>
    </div>
  );
}
