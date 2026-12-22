import { track } from "@vercel/analytics";

import { SIGNUP_JOB_QUERY_PARAM } from "@/core/acquisition/signup-link";

export const SIGNUP_LINK_EVENT = "Sign-up link";

export function trackSignupLink(signupHref: string, page: Location): void {
  let job: string | null = null;
  try {
    job = new URL(signupHref, page.href).searchParams.get(SIGNUP_JOB_QUERY_PARAM);
  } catch {
    job = null;
  }
  track(SIGNUP_LINK_EVENT, { page: page.pathname, job });
}
