"use server";

import type { RegisterOnboardingProfileData } from "@/features/user/register/register-onboarding-profile.interactor";
import type { SaveOnboardingWizardProgressData } from "@/features/onboarding-wizard/save-onboarding-wizard-progress.interactor";
import type { SelectOnboardingJobData } from "@/features/onboarding-funnel/select-onboarding-job.interactor";
import type { ApplyOnboardingPlaybookData } from "@/features/onboarding-funnel/apply-onboarding-playbook.interactor";
import type { RecordDiscoveryAnswerData } from "@/features/onboarding-funnel/record-discovery-answer.interactor";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { appRedirectHref } from "@/features/auth/next/app-redirect";
import { getLocale } from "next-intl/server";

import {
  getApplyOnboardingPlaybookInteractor,
  getCompleteOnboardingSetupStepInteractor,
  getCompleteOnboardingWizardInteractor,
  getRecordDiscoveryAnswerInteractor,
  getRegisterOnboardingProfileInteractor,
  getSaveOnboardingWizardProgressInteractor,
  getSelectOnboardingJobInteractor,
} from "@/core/di";
import { serializeResult, serializeTypedResult, settleActionResult } from "@/core/utils/action-result";
import { isRedirect } from "@/core/auth/auth-outcome";
import { refuseBots } from "@/core/security/bot-check";
import {
  clearRegisteredAdClicksFromCookie,
  readRegistrationAdAttribution,
} from "@/features/acquisition/next/ad-attribution-cookie";
import {
  forgetSignupJourney,
  readRegistrationSignupSource,
  readRegistrationSignupTemplate,
} from "@/features/acquisition/next/signup-journey-cookie";
import { appLocaleOrDefault } from "@/i18n/locale-registry";
import { buildLocalePath } from "@/i18n/locale-paths";
import * as ErrorReporter from "@/core/observability/server";

async function settleInLocale<T>(outcome: Parameters<typeof settleActionResult<T>>[0]) {
  const settled = await settleActionResult(outcome);
  if (isRedirect(settled)) redirect(await appRedirectHref(settled.redirect));
  return settled;
}

export async function registerProfileAction(
  data: RegisterOnboardingProfileData,
  discovery?: RecordDiscoveryAnswerData,
) {
  const refused = await refuseBots();
  if (refused) return refused;

  const adAttribution = await readRegistrationAdAttribution();
  const signupSource = await readRegistrationSignupSource();
  const signupTemplate = await readRegistrationSignupTemplate();
  const registrationResult = await getRegisterOnboardingProfileInteractor().invoke(data, {
    adAttribution,
    signupSource,
    signupTemplate,
  });
  if (isRedirect(registrationResult)) redirect(await appRedirectHref(registrationResult.redirect));
  const result = await serializeResult(registrationResult);
  if (result.ok) {
    if (discovery) await getRecordDiscoveryAnswerInteractor().invoke(discovery).catch(ErrorReporter.captureException);
    await clearRegisteredAdClicksFromCookie();
    await forgetSignupJourney();
    refresh();
    const chosen =
      data.displayLanguage && data.displayLanguage !== "system" ? appLocaleOrDefault(data.displayLanguage) : null;
    redirect(buildLocalePath(chosen ?? (await getLocale()), result.data.redirectTo));
  }
  return result;
}

export async function completeOnboardingWizardAction() {
  const result = await serializeTypedResult(await settleInLocale(getCompleteOnboardingWizardInteractor().invoke()));
  if (result.ok) refresh();
  return result;
}

export async function saveOnboardingWizardProgressAction(data: SaveOnboardingWizardProgressData) {
  return serializeTypedResult(await settleInLocale(getSaveOnboardingWizardProgressInteractor().invoke(data)));
}

export async function completeOnboardingSetupStepAction() {
  return serializeTypedResult(await settleInLocale(getCompleteOnboardingSetupStepInteractor().invoke()));
}

export async function selectOnboardingJobAction(data: SelectOnboardingJobData) {
  return serializeTypedResult(await settleInLocale(getSelectOnboardingJobInteractor().invoke(data)));
}

export async function applyOnboardingPlaybookAction(data: Pick<ApplyOnboardingPlaybookData, "playbook">) {
  const locale = appLocaleOrDefault(await getLocale());
  const result = await serializeTypedResult(
    await settleInLocale(getApplyOnboardingPlaybookInteractor().invoke({ playbook: data.playbook, locale })),
  );
  if (result.ok) refresh();
  return result;
}
