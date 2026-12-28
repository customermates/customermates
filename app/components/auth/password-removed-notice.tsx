"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { forgetPasswordRemovedAction, requestOwnPasswordResetAction } from "@/app/[locale]/(public)/auth/actions";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRouter } from "@/i18n/navigation";

const PASSWORD_REMOVED_TOAST_ID = "password-removed";

export function PasswordRemovedNotice() {
  const t = useTranslations();
  const router = useRouter();

  useEffect(() => {
    async function sendPasswordMail() {
      const { sentTo } = await requestOwnPasswordResetAction();
      if (sentTo === null) {
        router.push("/auth/forgot-password");
        return;
      }
      toast.success(t("AuthMethods.magicLink.sentTitle"), {
        description: t("ForgotPasswordForm.sentBody", { email: sentTo }),
      });
    }

    const timer = setTimeout(() => {
      toast.warning(t("PasswordRemovedNotice.body"), {
        id: PASSWORD_REMOVED_TOAST_ID,
        duration: Infinity,
        action: {
          label: t("PasswordRemovedNotice.setPassword"),
          onClick: () => runUserAction(sendPasswordMail),
        },
      });
      runUserAction(forgetPasswordRemovedAction);
    }, 0);

    return () => clearTimeout(timer);
  }, [router, t]);

  return null;
}
