"use client";

import type { ReactNode } from "react";
import type { SetupProgress } from "./navigation-data";

import { ArrowRight, Check, X } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { TRIAL_END_WINDOW_DAYS } from "@/core/commercial/plan-fit";
import { useRootStore } from "@/core/stores/root-store.provider";
import { actionData } from "@/core/utils/action-data";
import { cn } from "@/core/utils/cn";
import { IntlLink } from "@/i18n/navigation";

import { billingHref, settingsHref } from "@/core/navigation/settings-routes";

import { getContactsStepAction } from "./actions";
import { rememberGetStartedDismissed, wasGetStartedDismissed } from "./get-started-dismissal";

function connectedByNow(onPageLoad: boolean | null, list: { isReady: boolean; items: unknown[] }) {
  return onPageLoad !== null && list.isReady ? list.items.length > 0 : onPageLoad;
}

function StepMark({ done }: { done: boolean }) {
  return (
    <span aria-hidden className="get-started-mark" data-done={done ? "" : undefined}>
      {done ? <Check className="size-3" /> : null}
    </span>
  );
}

function StepLink({
  done,
  href,
  trailing,
  children,
  onNavigate,
}: {
  done: boolean;
  href: string;
  trailing?: ReactNode;
  children: ReactNode;
  onNavigate?: () => void;
}) {
  return (
    <IntlLink
      className={cn("get-started-step", done && "get-started-step-done")}
      href={href}
      prefetch={false}
      onClick={onNavigate}
    >
      <StepMark done={done} />

      <span className="min-w-0 flex-1 truncate">{children}</span>

      {trailing}
    </IntlLink>
  );
}

type Props = {
  workspaceKey: string;
  setupProgress: SetupProgress | null;
  trialDaysLeft: number | null;
  canOpenBilling: boolean;
  onNavigate?: () => void;
};

export const GetStartedSidebarCard = observer(
  ({ workspaceKey, setupProgress, trialDaysLeft, canOpenBilling, onNavigate }: Props) => {
    const t = useTranslations();
    const { connectedAppsStore, connectedAccountsStore, recordWorkspaceStore } = useRootStore();
    const [dismissedKey, setDismissedKey] = useState<string | null>(null);
    const [contactsAddedKey, setContactsAddedKey] = useState<string | null>(null);

    const dismiss = useCallback(() => {
      rememberGetStartedDismissed(workspaceKey);
      setDismissedKey(workspaceKey);
    }, [workspaceKey]);

    useLayoutEffect(() => {
      if (wasGetStartedDismissed(workspaceKey)) dismiss();
    }, [dismiss, workspaceKey]);

    const contacts = setupProgress?.contacts ?? null;
    const contactsAdded = contacts && (contacts.added || contactsAddedKey === workspaceKey);
    const agentConnected = connectedByNow(setupProgress?.agentConnected ?? null, connectedAppsStore);
    const inboxConnected = connectedByNow(setupProgress?.inboxConnected ?? null, connectedAccountsStore);
    const showPlan = trialDaysLeft !== null && trialDaysLeft > TRIAL_END_WINDOW_DAYS && canOpenBilling;
    const setupSteps = [contactsAdded, agentConnected, inboxConnected].filter((done) => done !== null);
    const setupDone = setupSteps.filter(Boolean).length;
    const checklistOpen = dismissedKey !== workspaceKey && setupDone < setupSteps.length;
    const awaitsContacts = checklistOpen && contactsAdded === false;

    useEffect(() => {
      if (!awaitsContacts) return;
      return recordWorkspaceStore.subscribe(async () => {
        const step = await actionData(getContactsStepAction());
        if (step?.added) setContactsAddedKey(workspaceKey);
      });
    }, [awaitsContacts, recordWorkspaceStore, workspaceKey]);

    if (!checklistOpen) {
      return showPlan ? (
        <IntlLink
          className="get-started-trial group-data-[collapsible=icon]:hidden"
          data-trial-reminder=""
          href={billingHref()}
          prefetch={false}
          onClick={onNavigate}
        >
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {t("Subscription.status.trialDaysLeft", { days: trialDaysLeft })}
          </span>

          <span className="get-started-trial-cta">
            {t("AgentStart.stepPlan")}

            <ArrowRight aria-hidden className="size-3" />
          </span>
        </IntlLink>
      ) : null;
    }

    const total = setupSteps.length + (showPlan ? 1 : 0);

    return (
      <section
        aria-labelledby="get-started-title"
        className="relative flex flex-col gap-1 rounded-lg border border-border bg-card p-3 shadow-xs group-data-[collapsible=icon]:hidden"
        data-get-started-card=""
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-xs font-medium" id="get-started-title">
            {t("AgentStart.getStarted")}
          </h2>

          <span className="ml-auto text-[11px] text-muted-foreground">
            {t("AgentStart.progress", { done: setupDone, total })}
          </span>

          <Button
            aria-label={t("AgentStart.sidebarDismiss")}
            className="-mr-1 size-6"
            size="icon-xs"
            type="button"
            variant="ghost"
            onClick={dismiss}
          >
            <X aria-hidden />
          </Button>
        </div>

        {contacts === null || contactsAdded === null ? null : (
          <StepLink
            done={contactsAdded}
            href={contactsAdded ? `/records/${contacts.typeId}` : `/records/${contacts.typeId}?import=true`}
            onNavigate={onNavigate}
          >
            {t("AgentStart.stepContacts")}
          </StepLink>
        )}

        {agentConnected === null ? null : (
          <StepLink done={agentConnected} href={settingsHref("connections")} onNavigate={onNavigate}>
            {t("AgentStart.stepAgent")}
          </StepLink>
        )}

        {inboxConnected === null ? null : (
          <StepLink done={inboxConnected} href={settingsHref("connections")} onNavigate={onNavigate}>
            {t("AgentStart.stepInbox")}
          </StepLink>
        )}

        {showPlan ? (
          <StepLink
            done={false}
            href={billingHref()}
            trailing={
              <span className="shrink-0 text-[11px] text-muted-foreground">
                {t("AgentStart.daysLeft", { count: trialDaysLeft })}
              </span>
            }
            onNavigate={onNavigate}
          >
            {t("AgentStart.stepPlan")}
          </StepLink>
        ) : null}
      </section>
    );
  },
);
