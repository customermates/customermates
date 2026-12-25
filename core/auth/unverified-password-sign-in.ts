import { BASE_ERROR_CODES } from "@better-auth/core/error";
import { APIError } from "better-auth/api";

import { requestField } from "./request-field";

type UnverifiedCredential = { passwordHash: string | null };

type PasswordSignIn = {
  body: unknown;
  findUnverifiedCredential: (email: string) => Promise<UnverifiedCredential | null>;
  verifyPassword: (hash: string, password: string) => Promise<boolean>;
  hashPassword: (password: string) => Promise<unknown>;
};

export async function unverifiedPasswordSignInRefusal(signIn: PasswordSignIn): Promise<APIError | null> {
  const email = requestField(signIn.body, "email")?.trim().toLowerCase();
  const password = requestField(signIn.body, "password");
  if (!email || password === null) return null;

  const credential = await signIn.findUnverifiedCredential(email);
  if (!credential) return null;

  if (credential.passwordHash) await signIn.verifyPassword(credential.passwordHash, password);
  else await signIn.hashPassword(password);
  return APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
}
