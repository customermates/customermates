"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { usePageRests } from "../signin/use-page-rests";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { AppLink } from "@/components/shared/app-link";
import { Alert } from "@/components/shared/alert";
import { CopyableCode } from "@/components/shared/copyable-code";
import { useEntryStore } from "@/app/stores/entry-store.provider";
import { leavePage, reloadPage } from "@/core/browser/leaving-page";
import { useRouter } from "@/i18n/navigation";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { CONFIRMATION_CODE_LOG_COMMAND } from "@/features/auth/email-code";
import { pathWithWayBack } from "@/features/auth/sign-up-way-back";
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
  wayBack?: string;
};

function strong(chunks: ReactNode) {
  return <strong className="font-medium text-foreground">{chunks}</strong>;
}

function VerifyEmailCardContent({
  codeInServerLog,
  inviterName,
  onboardingIntent,
  retiredLink,
  wayBack,
  ...now
}: Props) {
  const [accepted, setAccepted] = useState<Pick<Props, "email" | "pendingSignup"> | null>(null);
  const { email, pendingSignup } = accepted ?? now;
  const t = useTranslations();
  const router = useRouter();
  const { signInStore } = useEntryStore();
  const linksWait = !usePageRests();
  const hrefTo = (path: string) =>
    onboardingIntent ? pathWithOnboardingIntent(path, onboardingIntent) : pathWithWayBack(path, wayBack);
  const signInHref = hrefTo("/auth/signin");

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
              onVerified={(next) => {
                setAccepted({ email, pendingSignup });
                return next && !onboardingIntent ? leavePage(next) : reloadPage();
              }}
            />

            {pendingSignup ? (
              <div className="flex w-full justify-center">
                <AppLink href={hrefTo("/auth/signup")} id="verify-email-other-address" prefetchOnIntent={linksWait}>
                  {t("AuthMethods.magicLink.useAnotherEmail")}
                </AppLink>
              </div>
            ) : null}
          </>
        )}
      </AppCardBody>

      {email === undefined ? (
        <AppCardFooter>
          <div className="flex w-full flex-col gap-2">
            <Button className="w-full" onClick={() => router.push(signInHref)}>
              {t("SignInForm.signInCta")}
            </Button>

            {codeInServerLog ? null : (
              <Button
                className="w-full"
                id="verify-email-sign-in-link"
                variant="secondary"
                onClick={() => {
                  signInStore.methods.clearMagicLink();
                  signInStore.methods.setMethod("magicLink");
                  router.push(signInHref);
                }}
              >
                {t("AuthMethods.magicLink.signInCta")}
              </Button>
            )}
          </div>
        </AppCardFooter>
      ) : null}
    </AppCard>
  );
}

export const VerifyEmailCard = serverRenderedClient(VerifyEmailCardContent);
