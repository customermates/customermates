"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { connectFailure } from "@/ee/messaging/connect/connect-failure";

import { forgetOnboardingConnect, readOnboardingConnect, withOnboardingReturn } from "./onboarding-connect-return";

const RESULT_PARAMS = ["account_id", "provider", "state", "status", "error_type", "error_detail", "error_title"];

export function ConnectedAccountsStatusToast() {
  const t = useTranslations();
  const searchParams = useSearchParams();

  useEffect(() => {
    const connected = searchParams.has("account_id");
    const failure = connectFailure(searchParams);
    if (!connected && !failure) return;

    const onboardingChannel = readOnboardingConnect();

    const timer = setTimeout(() => {
      if (onboardingChannel) forgetOnboardingConnect();
      if (connected) {
        toast.success(t("ConnectedAccountsCard.connectedToastTitle"), {
          description: t("ConnectedAccountsCard.connectedToastDescription"),
        });
      } else if (failure) {
        toast.error(t(failure.titleKey), {
          description: t(failure.descriptionKey),
        });
      }
    }, 0);

    const params = new URLSearchParams(searchParams.toString());
    RESULT_PARAMS.forEach((key) => params.delete(key));
    if (onboardingChannel) withOnboardingReturn(params, onboardingChannel, connected);
    const query = params.toString();
    const path = window.location.pathname;
    window.history.replaceState(null, "", query ? `${path}?${query}` : path);

    return () => clearTimeout(timer);
  }, [searchParams, t]);

  return null;
}
