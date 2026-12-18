import type { TemplateSlug } from "@/core/templates/template-slugs";

import { SIGNUP_JOB_QUERY_PARAM, SIGNUP_PATH, SIGNUP_TEMPLATE_QUERY_PARAM } from "@/core/acquisition/signup-link";

export function homepageHeroSignupHref(template: TemplateSlug): string {
  const params = new URLSearchParams({
    [SIGNUP_JOB_QUERY_PARAM]: "followup",
    [SIGNUP_TEMPLATE_QUERY_PARAM]: template,
  });

  return `${SIGNUP_PATH}?${params.toString()}`;
}
