import { SIGNUP_JOB_QUERY_PARAM, SIGNUP_PATH } from "@/core/acquisition/signup-link";
import { buildLocalePath } from "@/i18n/locale-registry";

export const CLOUD_ORIGIN = "https://customermates.com";

export function cloudMateSignupUrl(locale: string): string {
  const url = new URL(buildLocalePath(locale, SIGNUP_PATH), CLOUD_ORIGIN);
  url.searchParams.set(SIGNUP_JOB_QUERY_PARAM, "workspace");
  return url.toString();
}
