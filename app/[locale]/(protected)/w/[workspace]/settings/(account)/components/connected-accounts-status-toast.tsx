"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { connectFailure } from "@/ee/messaging/connect/connect-failure";

const RESULT_PARAMS = ["account_id", "provider", "state", "status", "error_type", "error_detail", "error_title"];

export function ConnectedAccountsStatusToast() {
  const t = useTranslations();
  const searchParams = useSearchParams();

  useEffect(() => {
    const connected = searchParams.has("account_id");
    const failure = connectFailure(searchParams);
    if (!connected && !failure) return;

    const timer = setTimeout(() => {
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
    const query = params.toString();
    const path = window.location.pathname;
    window.history.replaceState(null, "", query ? `${path}?${query}` : path);

    return () => clearTimeout(timer);
  }, [searchParams, t]);

  return null;
}
