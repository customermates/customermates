import { APIError } from "better-auth/api";

import { passwordProblem } from "@/core/validation/password-policy";

import { requestField } from "./request-field";

export const PASSWORD_INVALID_CODE = "PASSWORD_INVALID";
export const PASSWORD_GUESSABLE_CODE = "PASSWORD_GUESSABLE";

type PasswordSource = {
  path: string;
  body: unknown;
  query?: unknown;
  emailForResetToken: (token: string) => Promise<string | null>;
  sessionEmail: () => Promise<string | null>;
};

export async function weakPasswordRefusal(source: PasswordSource): Promise<APIError | null> {
  let password: string | null;
  let email: string | null = null;

  if (source.path === "/sign-up/email") {
    password = requestField(source.body, "password");
    email = requestField(source.body, "email");
  } else if (source.path === "/reset-password") {
    password = requestField(source.body, "newPassword");
    const token = requestField(source.body, "token") ?? requestField(source.query, "token");
    if (password !== null && token) email = await source.emailForResetToken(token);
  } else if (source.path === "/change-password") {
    password = requestField(source.body, "newPassword");
    if (password !== null) email = await source.sessionEmail();
  } else return null;

  if (password === null) return null;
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
