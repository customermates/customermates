import { prisma } from "@/prisma/db";
import {
  SIGN_IN_FAILURES_PER_WINDOW,
  SIGN_IN_FAILURE_WINDOW_MS,
  signInFailureIdentifier,
} from "./sign-in-attempt-limit";

export async function signInAttemptsExhausted(email: string, now = new Date()): Promise<boolean> {
  const failures = await prisma.authVerification.count({
    where: {
      identifier: signInFailureIdentifier(email),
      createdAt: { gt: new Date(now.getTime() - SIGN_IN_FAILURE_WINDOW_MS) },
    },
  });
  return failures >= SIGN_IN_FAILURES_PER_WINDOW;
}

export async function recordSignInFailure(email: string, now = new Date()): Promise<void> {
  const identifier = signInFailureIdentifier(email);
  await prisma.authVerification.deleteMany({ where: { identifier, expiresAt: { lt: now } } });
  await prisma.authVerification.create({
    data: {
      id: crypto.randomUUID(),
      identifier,
      value: "",
      expiresAt: new Date(now.getTime() + SIGN_IN_FAILURE_WINDOW_MS),
    },
  });
}

export async function clearSignInFailures(email: string): Promise<void> {
  await prisma.authVerification.deleteMany({ where: { identifier: signInFailureIdentifier(email) } });
}
