"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";

import { usePageRests } from "../signin/use-page-rests";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { AppLink } from "@/components/shared/app-link";
import { Alert } from "@/components/shared/alert";
import { CopyableCode } from "@/components/shared/copyable-code";
import { reloadPage } from "@/core/browser/leaving-page";
import { useRouter } from "@/i18n/navigation";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { CONFIRMATION_CODE_LOG_COMMAND } from "@/features/auth/email-code";
import { pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";
import { EmailCodeForm } from "@/app/components/auth/email-code-form";
import { useRefreshOnTabReturn } from "@/hooks/use-refresh-on-tab-return";

type Props = {
  codeInServerLog?: boolean;
  email?: string;
  inviterName?: string;
  onboardingIntent?: string;
  retiredLink?: boolean;
  pendingSignup?: boolean;
};

function strong(chunks: ReactNode) {
  return <strong className="font-medium text-foreground">{chunks}</strong>;
}

function VerifyEmailCardContent({
  codeInServerLog,
  email,
  inviterName,
  onboardingIntent,
  retiredLink,
  pendingSignup,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const linksWait = !usePageRests();
  const signInHref = onboardingIntent ? pathWithOnboardingIntent("/auth/signin", onboardingIntent) : "/auth/signin";

  useRefreshOnTabReturn();

  return (
    <AppCard className="max-w-md">
      <CardHeroHeader subtitle={t("VerifyEmailCard.subtitle")} title={t("VerifyEmailCard.title")} />

      <AppCardBody>
        {inviterName ? (
          <Alert role="note">
            <p className="text-x-sm">{t("VerifyEmailCard.invitationFrom", { inviterName })}</p>
          </Alert>
        ) : null}

        {retiredLink ? (
          <Alert variant="info">
            <p className="text-x-sm">
              {email === undefined ? t("VerifyEmailCard.retiredLinkSignedOut") : t("VerifyEmailCard.retiredLink")}
            </p>
          </Alert>
        ) : null}

        {email === undefined ? (
          <>
            <p className="text-x-sm text-center">{t("VerifyEmailCard.signedOutBody")}</p>

            <div className="flex w-full justify-center">
              <AppLink href="/auth/forgot-password" prefetchOnIntent={linksWait}>
                {t("SignInForm.forgotPassword")}
              </AppLink>
            </div>
          </>
        ) : (
          <>
            <p className="text-x-sm text-center">
              {codeInServerLog
                ? t.rich("VerifyEmailCard.bodyServerLog", { email, strong })
                : t.rich("VerifyEmailCard.body", { email, strong })}
            </p>

            {codeInServerLog ? (
              <CopyableCode className="w-full" id="verify-email-log-command" value={CONFIRMATION_CODE_LOG_COMMAND} />
            ) : null}

            {pendingSignup ? (
              <p className="text-x-sm text-center text-muted-foreground" id="verify-email-existing-account">
                {codeInServerLog
                  ? t("VerifyEmailCard.existingAccountNoteServerLog")
                  : t("VerifyEmailCard.existingAccountNote")}
              </p>
            ) : null}

            <EmailCodeForm
              codeInServerLog={codeInServerLog}
              email={email}
              idPrefix="verify-email"
              onVerified={reloadPage}
            />
          </>
        )}
      </AppCardBody>

      {email === undefined ? (
        <AppCardFooter>
          <Button className="w-full" onClick={() => router.push(signInHref)}>
            {t("SignInForm.signInCta")}
          </Button>
        </AppCardFooter>
      ) : null}
    </AppCard>
  );
}

export const VerifyEmailCard = serverRenderedClient(VerifyEmailCardContent);
