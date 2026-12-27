import { cookies } from "next/headers";

import { env } from "@/env";

import { EMAIL_CODE_EXPIRES_IN_SECONDS } from "./email-code";
import { decodePendingSignup, encodePendingSignup, type PendingSignup } from "./pending-signup-codec";

export const PENDING_SIGNUP_COOKIE_NAME = "app.pending_signup";

export const PENDING_SIGNUP_MAX_AGE_SECONDS = EMAIL_CODE_EXPIRES_IN_SECONDS * 4;

export async function rememberPendingSignup(signup: PendingSignup): Promise<void> {
  (await cookies()).set(PENDING_SIGNUP_COOKIE_NAME, encodePendingSignup(signup), {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(env.BASE_URL).protocol === "https:",
    path: "/",
    maxAge: PENDING_SIGNUP_MAX_AGE_SECONDS,
  });
}

export async function pendingSignup(): Promise<PendingSignup | null> {
  const value = (await cookies()).get(PENDING_SIGNUP_COOKIE_NAME)?.value;
  return value ? decodePendingSignup(value) : null;
}

export async function pendingSignupEmail(): Promise<string | null> {
  return (await pendingSignup())?.email ?? null;
}

export async function forgetPendingSignup(): Promise<void> {
  (await cookies()).delete(PENDING_SIGNUP_COOKIE_NAME);
}
