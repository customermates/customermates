"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useRouter } from "@/i18n/navigation";
import {
  ADDRESS_NOT_CONFIRMED_KEY,
  ADDRESS_NOT_CONFIRMED_SERVER_LOG_KEY,
  SOCIAL_ERROR_FALLBACK_KEY,
  SOCIAL_ERROR_KEYS,
} from "./social-error-keys";

const RECOVERABLE_BY_PASSWORD = "accountNotLinked";
const RECOVERY_TOAST_DURATION_MS = 15000;

type Props = {
  entrySettled?: boolean;
  sendsEmail?: boolean;
};

function messageKeyOf(error: string | null, entrySettled: boolean, sendsEmail: boolean): string | null {
  if (error === null) return null;
  const key = SOCIAL_ERROR_KEYS[error] ?? SOCIAL_ERROR_FALLBACK_KEY;
  if (key !== ADDRESS_NOT_CONFIRMED_KEY) return key;
  if (!entrySettled) return null;
  return sendsEmail ? key : ADDRESS_NOT_CONFIRMED_SERVER_LOG_KEY;
}

export function SocialErrorToast({ entrySettled = true, sendsEmail = true }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const key = messageKeyOf(searchParams.get("error"), entrySettled, sendsEmail);

  useEffect(() => {
    if (key === null) return;

    const timer = setTimeout(() => {
      if (key === RECOVERABLE_BY_PASSWORD) {
        toast.error(t(`AuthSocialErrors.${key}`), {
          duration: RECOVERY_TOAST_DURATION_MS,
          action: {
            label: t("AuthSocialErrors.accountNotLinkedAction"),
            onClick: () => router.push("/auth/forgot-password"),
          },
        });
        return;
      }

      if (key === ADDRESS_NOT_CONFIRMED_SERVER_LOG_KEY) {
        toast.error(t(`AuthSocialErrors.${key}`), { duration: RECOVERY_TOAST_DURATION_MS });
        return;
      }

      toast.error(t(`AuthSocialErrors.${key}`));
    }, 0);

    const params = new URLSearchParams(searchParams.toString());
    params.delete("error");
    const query = params.toString();
    const path = window.location.pathname;
    window.history.replaceState(null, "", query ? `${path}?${query}` : path);

    return () => clearTimeout(timer);
  }, [key, router, searchParams, t]);

  return null;
}
