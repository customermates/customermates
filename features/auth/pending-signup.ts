import { cookies } from "next/headers";
import { z } from "zod";

import { env } from "@/env";

import { EMAIL_CODE_EXPIRES_IN_SECONDS } from "./email-code";

export const PENDING_SIGNUP_COOKIE_NAME = "app.pending_signup";

export const PENDING_SIGNUP_MAX_AGE_SECONDS = EMAIL_CODE_EXPIRES_IN_SECONDS * 4;

export async function rememberPendingSignup(email: string): Promise<void> {
  (await cookies()).set(PENDING_SIGNUP_COOKIE_NAME, email.trim().toLowerCase(), {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(env.BASE_URL).protocol === "https:",
    path: "/",
    maxAge: PENDING_SIGNUP_MAX_AGE_SECONDS,
  });
}

export async function pendingSignupEmail(): Promise<string | null> {
  const value = (await cookies()).get(PENDING_SIGNUP_COOKIE_NAME)?.value;
  const parsed = z.email().safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function forgetPendingSignup(): Promise<void> {
  (await cookies()).delete(PENDING_SIGNUP_COOKIE_NAME);
}
