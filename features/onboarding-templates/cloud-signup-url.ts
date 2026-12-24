import { SIGNUP_FROM_QUERY_PARAM, SIGNUP_JOB_QUERY_PARAM, SIGNUP_PATH } from "@/core/acquisition/signup-link";
import { CLOUD_ORIGIN } from "@/core/config/brand";
import { buildLocalePath } from "@/i18n/locale-paths";

const DEMO_PAGE = "/demo";

export function cloudMateSignupUrl(locale: string): string {
  const url = new URL(buildLocalePath(locale, SIGNUP_PATH), CLOUD_ORIGIN);
  url.searchParams.set(SIGNUP_JOB_QUERY_PARAM, "workspace");
  url.searchParams.set(SIGNUP_FROM_QUERY_PARAM, DEMO_PAGE);
  return url.toString();
}
