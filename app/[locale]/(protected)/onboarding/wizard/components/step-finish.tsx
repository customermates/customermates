"use client";

import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";

import { importWaitsForLists } from "./setup/setup-build-state";

export const StepFinish = observer(() => {
  const t = useTranslations();
  const { onboardingWizardStore: store, workspaceSetupStore } = useRootStore();
  const waiting = importWaitsForLists(workspaceSetupStore.setup);

  useEffect(() => {
    if (!waiting) runUserAction(store.complete);
  }, [store, waiting]);

  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-3" id="onboarding-finish" role="status">
      <ButtonSpinner className="size-5 text-muted-foreground" />

      <Button disabled={store.isSubmitting} type="button" variant="ghost" onClick={() => runUserAction(store.complete)}>
        {t("OnboardingWizard.finish")}
      </Button>
    </div>
  );
});
