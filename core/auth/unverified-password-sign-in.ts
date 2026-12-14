import { BASE_ERROR_CODES } from "@better-auth/core/error";
import { APIError } from "better-auth/api";

export const PASSWORD_SIGN_IN_PATH = "/sign-in/email";

type UnverifiedCredential = { passwordHash: string | null };

type PasswordSignIn = {
  body: unknown;
  findUnverifiedCredential: (email: string) => Promise<UnverifiedCredential | null>;
  verifyPassword: (hash: string, password: string) => Promise<boolean>;
  hashPassword: (password: string) => Promise<unknown>;
};

function field(source: unknown, key: string): string | null {
  if (!source || typeof source !== "object") return null;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

export async function unverifiedPasswordSignInRefusal(signIn: PasswordSignIn): Promise<APIError | null> {
  const email = field(signIn.body, "email")?.trim().toLowerCase();
  const password = field(signIn.body, "password");
  if (!email || password === null) return null;

  const credential = await signIn.findUnverifiedCredential(email);
  if (!credential) return null;

  if (credential.passwordHash) await signIn.verifyPassword(credential.passwordHash, password);
  else await signIn.hashPassword(password);
  return APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
}
