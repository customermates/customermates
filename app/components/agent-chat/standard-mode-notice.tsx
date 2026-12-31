"use client";

import { useTranslations } from "next-intl";

import type { AgentUsageView } from "@/ee/agent-chat/agent-usage.service";

import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

export function StandardModeNotice({ usage }: { usage: AgentUsageView }) {
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  const resetAt = intlStore.formatDescriptiveShortDate(new Date(usage.resetAt));

  return (
    <p className="px-1 pb-2 text-xs text-muted-foreground" data-testid="agent-standard-mode" role="status">
      {t("AgentChat.credits.standardMode", { resetAt })}
    </p>
  );
}
