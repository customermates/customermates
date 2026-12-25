"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { MailWarning } from "lucide-react";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { AppModal } from "@/components/modal/app-modal";
import { CopyableCode } from "@/components/shared/copyable-code";
import { TopBarActionButtons } from "@/components/shared/top-bar-action-buttons";
import { CONFIRMATION_CODE_LOG_COMMAND } from "@/features/auth/email-code";
import { useRouter } from "@/i18n/navigation";
import { EmailCodeForm } from "@/app/components/auth/email-code-form";

type Props = { codeInServerLog: boolean; email: string };

export function VerifyEmailAction({ codeInServerLog, email }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const title = t("EmailVerification.dialogTitle");

  return (
    <>
      <TopBarActionButtons
        actions={[
          {
            id: "verify-email",
            anchorId: "settings-profile-verify-email",
            icon: MailWarning,
            label: t("EmailVerification.verify"),
            onClick: () => setOpen(true),
          },
        ]}
      />

      <AppModal open={open} size="sm" title={title} onClose={() => setOpen(false)}>
        <AppCard>
          <AppCardHeader>
            <h2 className="text-x-lg grow">{title}</h2>
          </AppCardHeader>

          <AppCardBody className="gap-4">
            <p className="text-sm text-muted-foreground">
              {codeInServerLog
                ? t.rich("VerifyEmailCard.bodyServerLog", {
                    email,
                    strong: (chunks) => <strong className="font-medium text-foreground">{chunks}</strong>,
                  })
                : t("EmailVerification.dialogBody", { email })}
            </p>

            {codeInServerLog ? (
              <CopyableCode
                className="w-full"
                id="settings-verify-email-log-command"
                value={CONFIRMATION_CODE_LOG_COMMAND}
              />
            ) : null}

            {open ? (
              <EmailCodeForm
                sendOnMount
                codeInServerLog={codeInServerLog}
                email={email}
                idPrefix="settings-verify-email"
                onVerified={() => {
                  setOpen(false);
                  router.refresh();
                }}
              />
            ) : null}
          </AppCardBody>
        </AppCard>
      </AppModal>
    </>
  );
}
