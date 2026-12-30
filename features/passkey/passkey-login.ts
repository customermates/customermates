import type { AuthService } from "@/features/auth/auth.service";
import type { TenantUser } from "@/features/user/user.schema";
import type { PasskeyConfirmation, PasskeyRepo } from "./passkey.repo";

import { FRESH_SIGN_IN_MS, PASSKEY_CONFIRMATION_MS } from "./passkey.schema";

export type PasskeyLogin = { authUserId: string; email: string; sessionId: string; freshSignIn: boolean };

export async function passkeyLogin(
  authService: Pick<AuthService, "getInteractiveSession">,
  user: Pick<TenantUser, "email" | "via">,
  now: Date,
): Promise<PasskeyLogin | null> {
  if (user.via) return null;
  const session = await authService.getInteractiveSession();
  if (!session || session.user.email !== user.email) return null;
  const signedInAt = new Date(session.session.createdAt).getTime();
  return {
    authUserId: session.user.id,
    email: session.user.email,
    sessionId: session.session.id,
    freshSignIn: now.getTime() - signedInAt < FRESH_SIGN_IN_MS,
  };
}

export function recentPasskeyConfirmation(
  passkeys: Pick<PasskeyRepo, "findConfirmation">,
  { sessionId }: Pick<PasskeyLogin, "sessionId">,
  now: Date,
): Promise<PasskeyConfirmation | null> {
  return passkeys.findConfirmation(sessionId, new Date(now.getTime() - PASSKEY_CONFIRMATION_MS));
}
