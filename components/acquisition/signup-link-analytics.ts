import type { OnboardingJob } from "@/features/onboarding-funnel/onboarding-job";

import { track } from "@vercel/analytics";

import { SIGNUP_JOB_QUERY_PARAM } from "@/core/acquisition/signup-link";
import { isSameSiteAgentLink, isSameSiteSignupLink } from "@/features/acquisition/campaign-link";

export const SIGNUP_LINK_EVENT = "Sign-up link";

const AGENT_JOB: OnboardingJob = "agent";

export function trackSignupLink(href: string, page: Location): void {
  if (isSameSiteAgentLink(href, page.href)) {
    track(SIGNUP_LINK_EVENT, { page: page.pathname, job: AGENT_JOB });
    return;
  }
  if (!isSameSiteSignupLink(href, page.href)) return;

  const job = new URL(href, page.href).searchParams.get(SIGNUP_JOB_QUERY_PARAM);
  track(SIGNUP_LINK_EVENT, { page: page.pathname, job });
}
