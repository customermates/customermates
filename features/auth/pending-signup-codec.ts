import { z } from "zod";

import { openSecret, sealSecret } from "@/core/security/secret-box";
import { decodeJson } from "@/features/acquisition/signup-parsing";

const PENDING_SIGNUP_BINDING = ["pending-signup"];

const PendingSignupSchema = z.object({
  email: z.email(),
  authUserId: z.string().min(1),
  callbackURL: z.string().optional(),
});

export type PendingSignup = z.infer<typeof PendingSignupSchema>;

export function encodePendingSignup(signup: PendingSignup): string {
  return sealSecret(JSON.stringify(signup), PENDING_SIGNUP_BINDING);
}

export function decodePendingSignup(value: string): PendingSignup | null {
  try {
    return decodeJson(PendingSignupSchema, openSecret(value, PENDING_SIGNUP_BINDING));
  } catch {
    return null;
  }
}
