"use client";

import type { WorkspaceSetupFailure, WorkspaceSetupPhase } from "@/ee/workspace-setup/workspace-setup.schema";

import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";

import { supportMailHref } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/support-mail-href";
import { Button } from "@/components/ui/button";

export function useSetupPhaseLabels(): Record<WorkspaceSetupPhase, string> {
  const t = useTranslations();
  return {
    dataModel: t("WorkspaceSetup.build.phases.dataModel"),
    views: t("WorkspaceSetup.build.phases.views"),
    records: t("WorkspaceSetup.build.phases.records"),
    dashboard: t("WorkspaceSetup.build.phases.dashboard"),
    knowledgeBase: t("WorkspaceSetup.build.phases.knowledgeBase"),
  };
}

export function useSetupFailureMessage() {
  const t = useTranslations();
  const messages: Record<WorkspaceSetupFailure, string> = {
    spendCap: t("WorkspaceSetup.failures.spendCap"),
    aiUnavailable: t("WorkspaceSetup.failures.aiUnavailable"),
    generation: t("WorkspaceSetup.failures.generation"),
    invalidPlan: t("WorkspaceSetup.failures.invalidPlan"),
    schemaChanged: t("WorkspaceSetup.failures.schemaChanged"),
    permission: t("WorkspaceSetup.failures.permission"),
    dependency: t("WorkspaceSetup.failures.dependency"),
    error: t("WorkspaceSetup.failures.error"),
  };
  return (failure: WorkspaceSetupFailure | null) => messages[failure ?? "error"];
}

export function SetupSupportButton({ size }: { size?: "xs" }) {
  const t = useTranslations();
  return (
    <Button
      className={size ? "self-start" : undefined}
      size={size}
      type="button"
      variant="secondary"
      onClick={() => {
        const href = supportMailHref(t("WorkspaceSetup.failures.supportSubject"));
        if (href) window.location.assign(href);
      }}
    >
      <Mail />

      {t("WorkspaceSetup.failures.contactSupport")}
    </Button>
  );
}
