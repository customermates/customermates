import { VerifyEmailCard } from "./verify-email-card";

import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";

import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { getAuthService } from "@/core/di";
import { requireAccountState } from "@/features/auth/next/require";
import { resolveRequestAccountState } from "@/features/auth/next/resolve-account-state";
import { NOINDEX_NOFOLLOW_METADATA } from "@/core/seo/noindex-metadata";
import {
  ONBOARDING_INTENT_QUERY_PARAM,
  onboardingIntentAuthRedirects,
  pathWithOnboardingIntent,
} from "@/features/company/onboarding-intent-url";
import { resolveOnboardingIntent } from "@/features/company/next/onboarding-intent";
import { buildLocalePath } from "@/i18n/locale-paths";
import { RETIRED_VERIFICATION_LINK_PARAM, RETIRED_VERIFICATION_LINK_VALUE } from "@/features/auth/email-code";
import { pendingSignupEmail } from "@/features/auth/pending-signup";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX_NOFOLLOW_METADATA;

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function VerifyEmailPage({ searchParams }: Props) {
  const params = await searchParams;
  const onboardingIntent = await resolveOnboardingIntent(params[ONBOARDING_INTENT_QUERY_PARAM]);
  const locale = await getLocale();
  const codeInServerLog = getAuthService().writesConfirmationCodesToLog();

  const activeIntent = onboardingIntent.status === "valid" ? onboardingIntent : null;
  const invitation = activeIntent?.type === "invitation" ? activeIntent : null;
  if (invitation) {
    const current = await resolveRequestAccountState();
    if (current.sessionUser && current.emailVerified === true)
      redirect(buildLocalePath(locale, pathWithOnboardingIntent("/auth/invitation", invitation.intent)));
    if (current.sessionUser) {
      return (
        <CenteredCardPage>
          <VerifyEmailCard
            codeInServerLog={codeInServerLog}
            email={current.sessionUser.email}
            inviterName={invitation.inviterName}
            onboardingIntent={invitation.intent}
            pendingSignup={false}
            retiredLink={params[RETIRED_VERIFICATION_LINK_PARAM] === RETIRED_VERIFICATION_LINK_VALUE}
          />
        </CenteredCardPage>
      );
    }
  }
  const pendingEmail = await pendingSignupEmail();
  const resolution = await requireAccountState(
    activeIntent && !pendingEmail
      ? ["overdueVerification", "unregistered"]
      : ["overdueVerification", "unregistered", "unauthenticated"],
    "/",
    activeIntent ? onboardingIntentAuthRedirects(activeIntent.intent) : undefined,
  );
  if (activeIntent?.type === "createCompany" && activeIntent.authUserId !== resolution.sessionUser?.id)
    redirect(buildLocalePath(locale, "/auth/error?type=invalidOnboardingIntent"));
  const awaitsVerificationBeforeOnboarding =
    resolution.state === "unregistered" && !activeIntent && resolution.emailVerified === false;
  if (resolution.state === "unregistered" && !awaitsVerificationBeforeOnboarding) {
    const destination = activeIntent
      ? pathWithOnboardingIntent(
          activeIntent.type === "invitation" ? "/auth/invitation" : "/onboarding/wizard",
          activeIntent.intent,
        )
      : "/onboarding";
    redirect(buildLocalePath(locale, destination));
  }

  const retiredLink = params[RETIRED_VERIFICATION_LINK_PARAM] === RETIRED_VERIFICATION_LINK_VALUE;
  const pendingSignup = resolution.state === "unauthenticated" && pendingEmail !== null;

  return (
    <CenteredCardPage>
      <VerifyEmailCard
        codeInServerLog={codeInServerLog}
        email={resolution.sessionUser?.email ?? (pendingSignup ? (pendingEmail ?? undefined) : undefined)}
        inviterName={invitation?.inviterName}
        onboardingIntent={activeIntent?.intent}
        pendingSignup={pendingSignup}
        retiredLink={retiredLink}
      />
    </CenteredCardPage>
  );
}
