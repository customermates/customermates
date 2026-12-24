"use client";

import { useCallback, useEffect } from "react";
import { toast, type ExternalToast } from "sonner";
import { useTranslations } from "next-intl";

import { AppLink } from "@/components/shared/app-link";
import { SIGNIN_PATH } from "@/core/acquisition/signup-link";
import { isLeavingPage } from "@/core/browser/leaving-page";
import { CLOUD_ORIGIN } from "@/core/config/brand";
import { registerApplicationErrorHandler, isDemoEnvironment } from "@/core/errors/report-application-error";
import { hasWorkspaceChanged, notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { isClientTransportError } from "@/core/errors/client-transport-error";
import { isDeploymentSkewError } from "@/core/errors/deployment-skew";

function containsString(error: unknown, searchString: string): boolean {
  if (typeof error === "string") return error.includes(searchString);
  if (error instanceof Error) return error.message.includes(searchString);
  try {
    return JSON.stringify(error).includes(searchString);
  } catch {
    return false;
  }
}

function isNoise(error: unknown): boolean {
  if (!error) return true;
  if (containsString(error, "NEXT_REDIRECT")) return true;
  if (containsString(error, "ResizeObserver loop")) return true;
  return false;
}

function useApplicationErrorHandler(): (error: unknown, options?: ExternalToast) => void {
  const t = useTranslations();

  return useCallback(
    (error: unknown, options?: ExternalToast) => {
      if (isNoise(error) || notifyIfWorkspaceChanged(error) || hasWorkspaceChanged()) return;
      if (isDeploymentSkewError(error)) {
        toast.info(t("ErrorCard.newVersion"), {
          id: "deployment-skew",
          duration: Infinity,
          action: { label: t("ErrorCard.reload"), onClick: () => window.location.reload() },
        });
        return;
      }
      if (isClientTransportError(error)) {
        if (!isLeavingPage()) toast.warning(t("ErrorCard.transportInterrupted"), ...(options ? [options] : []));
        return;
      }
      if (isDemoEnvironment()) {
        toast.warning(
          t.rich("ErrorCard.demoModeError", {
            link: (chunks) => (
              <AppLink external appearance="inline" href={`${CLOUD_ORIGIN}${SIGNIN_PATH}`}>
                {chunks}
              </AppLink>
            ),
          }),
          ...(options ? [options] : []),
        );
        return;
      }
      toast.error(t("ErrorCard.unexpectedError"), ...(options ? [options] : []));
    },
    [t],
  );
}

export function UnexpectedErrorToaster() {
  const handleApplicationError = useApplicationErrorHandler();

  useEffect(() => {
    function handlePromise(e: PromiseRejectionEvent) {
      if (!isLeavingPage()) handleApplicationError(e.reason);
    }

    function handleErrorEvent(e: ErrorEvent) {
      if (!isLeavingPage()) handleApplicationError(e.error || e.message);
    }

    const unregister = registerApplicationErrorHandler(handleApplicationError);

    window.addEventListener("unhandledrejection", handlePromise);
    window.addEventListener("error", handleErrorEvent);

    return () => {
      unregister();
      window.removeEventListener("unhandledrejection", handlePromise);
      window.removeEventListener("error", handleErrorEvent);
    };
  }, [handleApplicationError]);

  return null;
}
