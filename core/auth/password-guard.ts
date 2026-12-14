import { APIError } from "better-auth/api";

import { passwordProblem } from "@/core/validation/password-policy";

export const PASSWORD_INVALID_CODE = "PASSWORD_INVALID";
export const PASSWORD_GUESSABLE_CODE = "PASSWORD_GUESSABLE";

type PasswordSource = {
  path: string;
  body: unknown;
  query?: unknown;
  emailForResetToken: (token: string) => Promise<string | null>;
  sessionEmail: () => Promise<string | null>;
};

function field(source: unknown, key: string): string | undefined {
  if (!source || typeof source !== "object") return undefined;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

export async function weakPasswordRefusal(source: PasswordSource): Promise<APIError | null> {
  let password: string | undefined;
  let email: string | null = null;

  if (source.path === "/sign-up/email") {
    password = field(source.body, "password");
    email = field(source.body, "email") ?? null;
  } else if (source.path === "/reset-password") {
    password = field(source.body, "newPassword");
    const token = field(source.body, "token") ?? field(source.query, "token");
    if (password !== undefined && token) email = await source.emailForResetToken(token);
  } else if (source.path === "/change-password") {
    password = field(source.body, "newPassword");
    if (password !== undefined) email = await source.sessionEmail();
  } else {
    return null;
  }

  if (password === undefined) return null;
  const problem = passwordProblem(password, email);
  if (problem === "invalid") {
    return new APIError("BAD_REQUEST", {
      code: PASSWORD_INVALID_CODE,
      message: "Use 8 to 128 characters with upper and lower case letters, a digit and a special character",
    });
  }
  if (problem === "guessable") {
    return new APIError("BAD_REQUEST", {
      code: PASSWORD_GUESSABLE_CODE,
      message: "This password is easy to guess: avoid common passwords and the account's email address",
    });
  }
  return null;
}
