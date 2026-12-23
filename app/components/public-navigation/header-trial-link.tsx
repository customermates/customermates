"use client";

import { useTranslations } from "next-intl";

import { marketingButtonClassName } from "@/components/marketing/marketing-button";
import { AppLink } from "@/components/shared/app-link";

type Props = {
  onNavigate?: () => void;
};

export function HeaderTrialLink({ onNavigate }: Props) {
  const t = useTranslations();

  return (
    <div className="flex [[data-session-hint]_&]:hidden">
      <AppLink
        appearance="unstyled"
        className={marketingButtonClassName({ size: "sm" })}
        data-header-trial=""
        href="/auth/signup"
        onNavigate={onNavigate}
      >
        <span className="sm:hidden">{t("Common.actions.startTrialShort")}</span>

        <span className="max-sm:hidden">{t("Common.actions.startTrial")}</span>
      </AppLink>
    </div>
  );
}
