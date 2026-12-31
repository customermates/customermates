"use client";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { Suspense, useEffect, useState } from "react";

import { useMoveOnWhenSignedIn } from "../../use-move-on-when-signed-in";
import { AuthMethodActions, AuthMethodTabs } from "./auth-method-tabs";
import { usePageRests } from "./use-page-rests";

import { SocialErrorToast } from "@/app/[locale]/(public)/auth/social-error-toast";
import { useEntryStore } from "@/app/stores/entry-store.provider";

import { usePathWithVisitCampaign } from "@/components/acquisition/visit-campaign";
import { AppLink } from "@/components/shared/app-link";
import { LEGAL_DOCUMENT_LINKS } from "@/components/shared/legal-document-links";
import { FormInput } from "@/components/forms/form-input";
import { PasswordInput } from "@/components/forms/password-input";
import { AppForm } from "@/components/forms/form-context";
import { FormCheckbox } from "@/components/forms/form-checkbox";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { Alert } from "@/components/shared/alert";
import { pathWithWayBack, signUpWayBack } from "@/features/auth/sign-up-way-back";
import { pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

type Props = {
  callbackURL?: string;
  inviterName?: string;
  onboardingIntent?: string;
  sendsEmail?: boolean;
  socialProviders: { google: boolean; microsoft: boolean };
  workspaceName?: string | null;
};

const SignInFormContent = observer((props: Props) => {
  const { callbackURL, inviterName, onboardingIntent, sendsEmail, socialProviders, workspaceName } = props;

  const t = useTranslations();

  const { signInStore, appMode } = useEntryStore();
  const pageRests = usePageRests();
  useState(() => {
    signInStore.onInitOrRefresh({ callbackURL });
    signInStore.setWithUnsavedChangesGuard(false);
  });
  const { entrySettled, isLoading } = signInStore;
  const linksWait = !pageRests || !entrySettled;
  const isInvited = Boolean(onboardingIntent && inviterName);
  const workspace = workspaceName?.trim() ?? "";
  const signUpPath = usePathWithVisitCampaign(
    isInvited && onboardingIntent
      ? pathWithOnboardingIntent("/auth/signup", onboardingIntent)
      : pathWithWayBack("/auth/signup", signUpWayBack(callbackURL)),
  );

  useEffect(() => {
    if (signInStore.form.callbackURL !== callbackURL) signInStore.onInitOrRefresh({ callbackURL });
  }, [callbackURL, signInStore]);

  useMoveOnWhenSignedIn(signInStore);

  return (
    <AppForm store={signInStore}>
      <AppCard className="max-w-lg">
        <CardHeroHeader
          subtitle={t.rich("SignInForm.switchToSignUp", {
            registerLink: (chunks) => (
              <AppLink inheritSize appearance="inline" href={signUpPath} prefetchOnIntent={linksWait}>
                {chunks}
              </AppLink>
            ),
          })}
          title={t("SignInForm.signInTitle")}
        />

        <AppCardBody>
          <Suspense>
            <SocialErrorToast entrySettled={entrySettled} sendsEmail={sendsEmail} />
          </Suspense>

          {isInvited ? (
            <Alert className="mb-4" role="note">
              <p className="text-x-sm">
                {workspace
                  ? t("SignInForm.inviteSubtitleNamed", { inviterName: inviterName ?? "", workspace })
                  : t("SignInForm.inviteSubtitle", { inviterName: inviterName ?? "" })}
              </p>
            </Alert>
          ) : null}

          <AuthMethodTabs
            isLoading={isLoading}
            password={
              <>
                <FormInput required id="email" type="email" />

                <PasswordInput
                  required
                  id="password"
                  showPassword={signInStore.showPassword}
                  onToggleVisibility={signInStore.toggleShowPassword}
                />

                <div className="flex w-full justify-between items-start gap-3">
                  <FormCheckbox id="rememberMe" label={t("SignInForm.rememberMe")} />

                  <AppLink
                    href={
                      onboardingIntent
                        ? pathWithOnboardingIntent("/auth/forgot-password", onboardingIntent)
                        : "/auth/forgot-password"
                    }
                    prefetchOnIntent={linksWait}
                  >
                    {t("SignInForm.forgotPassword")}
                  </AppLink>
                </div>
              </>
            }
            providerLabel={(provider) => t("SignInForm.buttonLabel", { provider })}
            sendsEmail={sendsEmail}
            socialProviders={socialProviders}
            state={signInStore.methods}
            onContinueWithProvider={signInStore.continueWithProvider}
          />
        </AppCardBody>

        <AppCardFooter>
          <div className="flex w-full flex-col space-y-3 items-center">
            <AuthMethodActions
              isLoading={isLoading}
              magicLinkCta={t("AuthMethods.magicLink.signInCta")}
              passwordCta={t("SignInForm.signInCta")}
              sendsEmail={sendsEmail}
              socialProviders={socialProviders}
              state={signInStore.methods}
              onMagicLinkInstead={
                sendsEmail && signInStore.passwordRefused ? signInStore.requestMagicLinkInstead : undefined
              }
              onResendMagicLink={signInStore.requestMagicLink}
            />

            {appMode === "cloud" && !isInvited ? (
              <p className="text-x-xs text-subdued text-center mt-2 max-w-sm">
                {t.rich("SignInForm.agreeToTerms", LEGAL_DOCUMENT_LINKS)}
              </p>
            ) : null}
          </div>
        </AppCardFooter>
      </AppCard>
    </AppForm>
  );
});

export const SignInForm = serverRenderedClient(SignInFormContent);
