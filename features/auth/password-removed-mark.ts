import { env } from "@/env";
import { openSecret, sealSecret } from "@/core/security/secret-box";

export const PASSWORD_REMOVED_COOKIE_NAME = "app.password_removed";

const PASSWORD_REMOVED_BINDING = ["password-removed"];

const PASSWORD_REMOVED_MAX_AGE_SECONDS = 15 * 60;

export function passwordRemovedCookie(authUserId: string) {
  return {
    value: sealSecret(authUserId, PASSWORD_REMOVED_BINDING),
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: new URL(env.BASE_URL).protocol === "https:",
      path: "/",
      maxAge: PASSWORD_REMOVED_MAX_AGE_SECONDS,
    },
  };
}

export function isPasswordRemovedMarkOf(value: string | undefined, authUserId: string | undefined): boolean {
  if (!value || !authUserId) return false;
  try {
    return openSecret(value, PASSWORD_REMOVED_BINDING) === authUserId;
  } catch {
    return false;
  }
}
