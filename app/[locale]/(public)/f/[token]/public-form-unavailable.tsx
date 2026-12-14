"use client";

import { useTranslations } from "next-intl";

import { ErrorPageView } from "@/components/shared/error-page-view";
import { publicPageHomeHref } from "@/components/shared/public-page-home-href";
import { useRootStore } from "@/core/stores/root-store.provider";

export function PublicFormUnavailable({ rateLimited }: { rateLimited: boolean }) {
  const t = useTranslations();
  const { appMode } = useRootStore();

  return (
    <ErrorPageView
      backHref={publicPageHomeHref(appMode)}
      backLabel={t("PublicForm.toHome")}
      body={rateLimited ? t("PublicForm.rateLimitedBody") : t("PublicForm.unavailableBody")}
      subtitle={rateLimited ? t("PublicForm.rateLimitedSubtitle") : t("PublicForm.unavailableSubtitle")}
      title={rateLimited ? t("PublicForm.rateLimitedTitle") : t("PublicForm.unavailableTitle")}
    />
  );
}
