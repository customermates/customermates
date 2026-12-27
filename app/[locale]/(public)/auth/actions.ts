"use server";

import type { EmailSignInData } from "@/features/auth/sign-in-with-email.interactor";
import type { EmailSignUpData } from "@/features/auth/sign-up-with-email.interactor";
import type { RequestPasswordResetData } from "@/features/auth/request-password-reset.interactor";
import type { ResetPasswordData } from "@/features/auth/reset-password.interactor";
import type { RequestMagicLinkData } from "@/features/auth/request-magic-link.interactor";
import type { VerifyEmailCodeData } from "@/features/auth/verify-email-code.interactor";
import type { SendEmailCodeResult, VerifyEmailCodeResult } from "@/features/auth/email-code";
import type { DecideMcpConsentData } from "@/features/auth/decide-mcp-consent.interactor";
import type { JoinWorkspaceData } from "@/features/workspace/join-workspace.interactor";

import {
  getSignInWithEmailInteractor,
  getSignUpWithEmailInteractor,
  getRequestOwnPasswordResetInteractor,
  getRequestPasswordResetInteractor,
  getRequestMagicLinkInteractor,
  getContinueWithSocialsInteractor,
  getResetPasswordInteractor,
  getResendVerificationEmailInteractor,
  getVerifyEmailCodeInteractor,
  getDecideMcpConsentInteractor,
  getJoinWorkspaceInteractor,
} from "@/core/di";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";

import { serializeResult } from "@/core/utils/action-result";
import { refuseBots } from "@/core/security/bot-check";
import { isRedirect } from "@/core/auth/auth-outcome";
import { PASSWORD_REMOVED_COOKIE_NAME } from "@/features/auth/password-removed-mark";
import { buildLocalePath } from "@/i18n/locale-paths";
import { rememberSignupJourney } from "@/features/acquisition/next/signup-journey-cookie";
import { signupCampaignFromSignupRequest, signupLastPageFromRequest } from "@/features/acquisition/signup-source";

function lastPageOf(signupJourney: unknown): { signupLastPage?: string; signupCampaign?: string } {
  const signupLastPage = signupLastPageFromRequest(signupJourney);
  const signupCampaign = signupCampaignFromSignupRequest(signupJourney);
  return { ...(signupLastPage ? { signupLastPage } : {}), ...(signupCampaign ? { signupCampaign } : {}) };
}

export async function signInWithEmailAction(data: EmailSignInData) {
  const refused = await refuseBots();
  if (refused) return refused;

  const result = await getSignInWithEmailInteractor().invoke(data);
  if (isRedirect(result)) return { ok: true as const, data: { url: result.redirect } };

  const serialized = await serializeResult(result);
  if (serialized.ok) {
    return {
      ok: true as const,
      data: { url: serialized.data.callbackURL ?? "/" },
    };
  }

  return serialized;
}

export async function continueWithGoogleAction(
  callbackURL?: string,
  errorCallbackURL?: string,
  signupJourney?: unknown,
) {
  if (signupJourney !== undefined) await rememberSignupJourney(signupJourney);
  const result = await getContinueWithSocialsInteractor().invoke({
    provider: "google",
    callbackURL,
    errorCallbackURL,
    ...lastPageOf(signupJourney),
  });
  if (isRedirect(result)) redirect(result.redirect);

  return serializeResult(result);
}

export async function continueWithMicrosoftAction(
  callbackURL?: string,
  errorCallbackURL?: string,
  signupJourney?: unknown,
) {
  if (signupJourney !== undefined) await rememberSignupJourney(signupJourney);
  const result = await getContinueWithSocialsInteractor().invoke({
    provider: "microsoft",
    callbackURL,
    errorCallbackURL,
    ...lastPageOf(signupJourney),
  });
  if (isRedirect(result)) redirect(result.redirect);

  return serializeResult(result);
}

export async function signUpWithEmailAction(data: EmailSignUpData, signupJourney?: unknown) {
  const refused = await refuseBots();
  if (refused) return refused;

  const fromSignupForm = signupJourney !== undefined && data.onboardingIntent === undefined;
  if (fromSignupForm) await rememberSignupJourney(signupJourney);
  const result = await getSignUpWithEmailInteractor().invoke(
    fromSignupForm ? { ...data, ...lastPageOf(signupJourney) } : data,
  );
  if (isRedirect(result)) redirect(buildLocalePath(await getLocale(), result.redirect));

  return serializeResult(result);
}

export async function requestMagicLinkAction(data: RequestMagicLinkData, signupJourney?: unknown) {
  const refused = await refuseBots();
  if (refused) return refused;

  if (signupJourney !== undefined) await rememberSignupJourney(signupJourney);
  return serializeResult(getRequestMagicLinkInteractor().invoke({ ...data, ...lastPageOf(signupJourney) }));
}

export async function requestPasswordResetAction(data: RequestPasswordResetData) {
  const refused = await refuseBots();
  if (refused) return refused;

  return serializeResult(getRequestPasswordResetInteractor().invoke(data));
}

export async function requestOwnPasswordResetAction(): Promise<{ sentTo: string | null }> {
  return await getRequestOwnPasswordResetInteractor().invoke();
}

export async function forgetPasswordRemovedAction(): Promise<void> {
  (await cookies()).delete(PASSWORD_REMOVED_COOKIE_NAME);
}

export async function resetPasswordAction(data: ResetPasswordData) {
  return serializeResult(getResetPasswordInteractor().invoke(data));
}

export async function resendVerificationEmailFromAuthAction(): Promise<SendEmailCodeResult> {
  return await getResendVerificationEmailInteractor().invoke();
}

export async function verifyEmailCodeAction(data: VerifyEmailCodeData): Promise<VerifyEmailCodeResult> {
  return await getVerifyEmailCodeInteractor().invoke(data);
}

export async function decideMcpConsentAction(data: DecideMcpConsentData) {
  const refused = await refuseBots();
  if (refused) return refused;

  return serializeResult(getDecideMcpConsentInteractor().invoke(data));
}

export async function joinWorkspaceAction(data: JoinWorkspaceData) {
  return serializeResult(getJoinWorkspaceInteractor().invoke(data));
}
