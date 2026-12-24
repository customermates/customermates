"use client";

import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";

import { useMoveOnWhenSignedIn } from "../../use-move-on-when-signed-in";
import { AuthMethodActions, AuthMethodTabs } from "../signin/auth-method-tabs";
import { usePageRests } from "../signin/use-page-rests";

import { SocialErrorToast } from "@/app/[locale]/(public)/auth/social-error-toast";
import { useEntryStore } from "@/app/stores/entry-store.provider";
import { CONSENT_KEEP_CLEAR } from "@/components/acquisition/consent-keep-clear";
import { usePathWithVisitCampaign } from "@/components/acquisition/visit-campaign";
import { AppLink } from "@/components/shared/app-link";
import { LEGAL_DOCUMENT_LINKS } from "@/components/shared/legal-document-links";
import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { PasswordInput } from "@/components/forms/password-input";
import { Alert } from "@/components/shared/alert";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { Reveal } from "@/components/shared/reveal";
import { pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { useRouter } from "@/i18n/navigation";
import type { SignupRequest } from "@/features/acquisition/signup-source";

type Props = {
  invitationIntent?: string;
  inviterName?: string;
  socialProviders: { google: boolean; microsoft: boolean };
  workspaceName?: string | null;
};

const SignUpFormContent = observer(({ invitationIntent, inviterName, socialProviders, workspaceName }: Props) => {
  const t = useTranslations();
  const router = useRouter();
  const { signUpStore, appMode } = useEntryStore();
  const pageRests = usePageRests();
  useState(() => {
    signUpStore.onInitOrRefresh({ onboardingIntent: invitationIntent });
    signUpStore.setWithUnsavedChangesGuard(false);
  });
  const { isLoading, form } = signUpStore;
  const isInvited = Boolean(invitationIntent && inviterName);
  const workspace = workspaceName?.trim() ?? "";
  const signInPath = usePathWithVisitCampaign(
    invitationIntent ? pathWithOnboardingIntent("/auth/signin", invitationIntent) : "/auth/signin",
  );

  useEffect(() => {
    if (signUpStore.form.onboardingIntent !== invitationIntent)
      signUpStore.onInitOrRefresh({ onboardingIntent: invitationIntent });
  }, [invitationIntent, signUpStore]);

  useEffect(() => {
    if (pageRests) router.prefetch("/auth/verify-email");
  }, [pageRests, router]);

  useMoveOnWhenSignedIn(signUpStore);

  return (
    <AppForm store={signUpStore}>
      <AppCard className="max-w-lg">
        <CardHeroHeader
          subtitle={t.rich("SignUpForm.switchToSignIn", {
            signInLink: (chunks) => (
              <AppLink inheritSize appearance="inline" href={signInPath}>
                {chunks}
              </AppLink>
            ),
          })}
          title={isInvited ? t("SignUpForm.inviteTitle") : t("SignUpForm.title")}
        />

        <AppCardBody>
          <SocialErrorToast />

          {isInvited ? (
            <Alert className="mb-4" role="note">
              <p className="text-x-sm">
                {workspace
                  ? t("SignUpForm.inviteSubtitleNamed", { inviterName: inviterName ?? "", workspace })
                  : t("SignUpForm.inviteSubtitle", { inviterName: inviterName ?? "" })}
              </p>
            </Alert>
          ) : appMode === "cloud" ? (
            <Alert className="mb-4" variant="info">
              <p className="text-x-sm">{t("SignUpForm.accountSubtitle")}</p>
            </Alert>
          ) : null}

          <AuthMethodTabs
            isLoading={isLoading}
            password={
              <>
                <FormInput required id="email" type="email" />

                <Reveal show={Boolean(form.email?.trim())}>
                  <FormInput required id="confirmEmail" type="email" />
                </Reveal>

                <PasswordInput
                  required
                  id="password"
                  showPassword={signUpStore.showPassword}
                  onToggleVisibility={signUpStore.toggleShowPassword}
                />

                <FormInput required id="confirmPassword" type={signUpStore.showPassword ? "text" : "password"} />
              </>
            }
            providerLabel={(provider) => t("SignUpForm.buttonLabel", { provider })}
            socialProviders={socialProviders}
            state={signUpStore.methods}
            onContinueWithProvider={signUpStore.continueWithProvider}
          />
        </AppCardBody>

        <AppCardFooter>
          <div className="flex w-full flex-col space-y-3 items-center" {...CONSENT_KEEP_CLEAR}>
            <AuthMethodActions
              isLoading={isLoading}
              magicLinkCta={t("AuthMethods.magicLink.signUpCta")}
              passwordCta={isInvited ? t("SignUpForm.acceptInviteCta") : t("SignUpForm.signUpCta")}
              socialProviders={socialProviders}
              state={signUpStore.methods}
              onResendMagicLink={signUpStore.requestMagicLink}
            />

            {appMode === "cloud" && !isInvited ? (
              <p className="text-x-xs text-subdued text-center mt-2 max-w-sm">
                {t.rich("SignUpForm.agreeToTerms", LEGAL_DOCUMENT_LINKS)}
              </p>
            ) : null}
          </div>
        </AppCardFooter>
      </AppCard>
    </AppForm>
  );
});

function SignUpFormWithJourney({ signupJourney, ...props }: Props & { signupJourney?: SignupRequest }) {
  const { signUpStore } = useEntryStore();
  useState(() => {
    if (signupJourney) signUpStore.setSignupJourney(signupJourney);
  });

  useEffect(() => {
    if (signupJourney || signUpStore.signupJourney) signUpStore.setSignupJourney(signupJourney ?? null);
  }, [signupJourney, signUpStore]);

  return <SignUpFormContent {...props} />;
}

export const SignUpForm = serverRenderedClient(SignUpFormWithJourney);
