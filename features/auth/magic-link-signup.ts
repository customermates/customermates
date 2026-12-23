import { z } from "zod";

import * as ErrorReporter from "@/core/observability/server";
import { openSecret, sealSecret } from "@/core/security/secret-box";
import { EncodedSignupCampaignSchema } from "@/features/acquisition/signup-campaign";
import { SignupLastPageSchema } from "@/features/acquisition/signup-last-page";
import { decodeJson, parseHttpUrl } from "@/features/acquisition/signup-parsing";

const SIGNUP_QUERY_PARAM = "signup";
const SIGNUP_PURPOSE = "magic-link-signup";

export const MagicLinkSignupSchema = z.object({
  signupLastPage: SignupLastPageSchema.optional(),
  signupCampaign: EncodedSignupCampaignSchema.optional(),
});
export type MagicLinkSignup = z.infer<typeof MagicLinkSignupSchema>;

function boundTo(email: string): [purpose: string, email: string] {
  return [SIGNUP_PURPOSE, email.trim().toLowerCase()];
}

export function magicLinkWithSignup(link: string, email: string, signup: unknown): string {
  const parsed = MagicLinkSignupSchema.safeParse(signup);
  if (!parsed.success || (!parsed.data.signupLastPage && !parsed.data.signupCampaign)) return link;
  const url = new URL(link);
  try {
    url.searchParams.set(SIGNUP_QUERY_PARAM, sealSecret(JSON.stringify(parsed.data), boundTo(email)));
  } catch (error) {
    ErrorReporter.captureException(error, { level: "warning", tags: { kind: SIGNUP_PURPOSE } });
    return link;
  }
  return url.toString();
}

export function signupOfMagicLink(link: string | undefined, email: string): MagicLinkSignup | null {
  const sealed = parseHttpUrl(link)?.searchParams.get(SIGNUP_QUERY_PARAM);
  if (!sealed) return null;
  try {
    return decodeJson(MagicLinkSignupSchema, openSecret(sealed, boundTo(email)));
  } catch {
    return null;
  }
}
