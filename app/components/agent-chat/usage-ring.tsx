"use client";

import { observer } from "mobx-react-lite";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { useAgentChatStore, useAgentChatUiTargets } from "./agent-chat-store-context";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { assistantSurfaceProps } from "@/components/modal/assistant-surface";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OVERLAY_TOPMOST_LAYER_CLASS } from "@/components/ui/overlay-contract";
import { focusOverlayContent } from "@/components/ui/overlay-focus-target";
import { cn } from "@/core/utils/cn";
import { PLAN_CATALOG } from "@/core/commercial/plan-catalog";
import { PLAN_USAGE_WARNING_SHARE } from "@/app/components/upsell/plan-usage-meter";
import { nextMateUsagePlan } from "@/app/components/upsell/plan-upsell-highlights";
import { PlanUpsellNotice } from "@/app/components/upsell/plan-upsell-notice";

export const UsageRing = observer(function UsageRing() {
  const store = useAgentChatStore();
  const uiTargets = useAgentChatUiTargets();
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const openedByPointer = useRef(false);
  if (!store.usage) return null;
  const usage = store.usage;
  if (!usage.hasAllowance) return null;
  const pct = usage.usedPct;
  const used = intlStore.formatAllowanceShare(pct);
  const resetAt = intlStore.formatDayMonth(new Date(usage.resetAt));
  const circumference = 2 * Math.PI * 7;
  const nextPlan = nextMateUsagePlan(usage.plan);
  const nextMultiplier = nextPlan ? PLAN_CATALOG[nextPlan].entitlements.hostedAiUsageMultiplier : null;
  const offerNextPlan =
    nextPlan !== null &&
    typeof nextMultiplier === "number" &&
    (usage.plan === "starter" || pct >= PLAN_USAGE_WARNING_SHARE * 100);

  function leaveFocusUnderPointer(event: Event) {
    if (openedByPointer.current) event.preventDefault();
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) openedByPointer.current = false;
        setOpen(next);
      }}
    >
      <PopoverTrigger
        aria-label={t("AgentChat.credits.usage", { used })}
        className={cn(
          "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-accent",
          FOCUS_EDGE_CLASS,
        )}
        data-testid="agent-usage"
        id={uiTargets.usageId}
        onMouseEnter={() => {
          if (!open) openedByPointer.current = true;
          setOpen(true);
        }}
      >
        <svg className="-rotate-90 size-5" viewBox="0 0 18 18">
          <circle className="stroke-muted" cx="9" cy="9" fill="none" r="7" strokeWidth="3" />

          <circle
            className="stroke-foreground/70"
            cx="9"
            cy="9"
            fill="none"
            r="7"
            strokeDasharray={`${(circumference * Math.min(100, pct)) / 100} ${circumference}`}
            strokeLinecap="round"
            strokeWidth="3"
          />
        </svg>
      </PopoverTrigger>

      <PopoverContent
        {...assistantSurfaceProps()}
        align="end"
        aria-label={t("AgentChat.credits.usage", { used })}
        className={cn("w-64 space-y-1 p-3 text-xs text-muted-foreground", OVERLAY_TOPMOST_LAYER_CLASS)}
        side="top"
        onCloseAutoFocus={leaveFocusUnderPointer}
        onMouseLeave={() => setOpen(false)}
        onOpenAutoFocus={(event) => {
          if (!openedByPointer.current) focusOverlayContent(event);
        }}
      >
        <p className="font-medium text-foreground tabular-nums">
          {t("AgentChat.credits.usedOfMonthly", { used, resetAt })}
        </p>

        {usage.plan && (
          <p>
            {usage.multiplier === null
              ? t("AgentChat.credits.plan", { plan: t(`Subscription.planNames.${usage.plan}`) })
              : t("AgentChat.credits.planWithMultiplier", {
                  plan: t(`Subscription.planNames.${usage.plan}`),
                  multiplier: usage.multiplier,
                })}
          </p>
        )}

        {usage.recentTurnPct !== null && (
          <p className="tabular-nums">
            {t("AgentChat.credits.recentTurn", { used: intlStore.formatAllowanceShare(usage.recentTurnPct) })}
          </p>
        )}

        {offerNextPlan ? (
          <PlanUpsellNotice
            compact
            className="mt-2"
            id="mate-usage"
            plan={nextPlan}
            title={t("Subscription.picker.hostedAiUsage", { multiplier: nextMultiplier })}
            onNavigate={() => setOpen(false)}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
});
