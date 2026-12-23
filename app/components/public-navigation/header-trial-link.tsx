"use client";

import { useTranslations } from "next-intl";

import { marketingButtonClassName } from "@/components/marketing/marketing-button";
import { AppLink } from "@/components/shared/app-link";

const LABEL_CLASSES = {
  lg: { full: "max-lg:hidden", short: "lg:hidden" },
  sm: { full: "max-sm:hidden", short: "sm:hidden" },
} as const;

type Props = {
  onNavigate?: () => void;
  shortLabelBelow?: keyof typeof LABEL_CLASSES;
};

export function HeaderTrialLink({ onNavigate, shortLabelBelow = "sm" }: Props) {
  const t = useTranslations();
  const labelClasses = LABEL_CLASSES[shortLabelBelow];

  return (
    <div className="flex [[data-session-hint]_&]:hidden">
      <AppLink
        prefetchOnIntent
        appearance="unstyled"
        className={marketingButtonClassName({ size: "sm" })}
        data-header-trial=""
        href="/auth/signup"
        onNavigate={onNavigate}
      >
        <span className={labelClasses.short}>{t("Common.actions.startTrialShort")}</span>

        <span className={labelClasses.full}>{t("Common.actions.startTrial")}</span>
      </AppLink>
    </div>
  );
}
