import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import {
  PASSWORD_RESET_RATE_LIMITED_CODE,
  PASSWORD_RESET_REQUESTS_PER_HOUR,
  SIGN_IN_FAILURES_PER_WINDOW,
  SIGN_IN_RATE_LIMITED_CODE,
  passwordResetRequestedIdentifier,
  signInFailureIdentifier,
} from "@/features/auth/sign-in-attempt-limit";

vi.mock("@/core/di", async () => {
  const { AuthService } = await import("../auth.service");
  const service = new AuthService({} as never);
  return { getAuthService: () => service };
});
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => {
    const translate = (key: string) => key;
    return Promise.resolve(Object.assign(translate, { raw: translate }));
  },
}));

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;
const ORIGIN = "http://localhost:4000";
const PASSWORD = "CorrectHorse123!";
const createdEmails: string[] = [];

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

async function auth() {
  return (await import("@/features/auth/better-auth")).auth;
}

async function createLogin(): Promise<string> {
  const prisma = await db();
  const email = `sign-in-limit-${randomUUID()}@example.test`;
  const context = await (await auth()).$context;
  const id = randomUUID();
  createdEmails.push(email);
  await prisma.authUser.create({ data: { id, name: "Limit", email, emailVerified: true } });
  await prisma.authAccount.create({
    data: {
      id: randomUUID(),
      accountId: id,
      providerId: "credential",
      userId: id,
      password: await context.password.hash(PASSWORD),
    },
  });
  return email;
}

async function signInDirectly(email: string, password: string) {
  return (await auth()).api.signInEmail({
    headers: new Headers({ origin: ORIGIN }),
    body: { email, password, rememberMe: true },
  });
}

async function signInOverHttp(email: string, password: string, forwardedFor: string) {
  const { POST } = await import("@/app/api/auth/[...all]/route");
  const { NextRequest } = await import("next/server");
  return POST(
    new NextRequest(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": forwardedFor },
      body: JSON.stringify({ email, password, rememberMe: true }),
    }),
  );
}

async function failureCode(attempt: Promise<unknown>): Promise<string | undefined> {
  try {
    await attempt;
    return undefined;
  } catch (error) {
    return (error as { body?: { code?: string } }).body?.code;
  }
}

describeDatabase("sign-in attempt limit against the database", { timeout: 120_000 }, () => {
  afterEach(async () => {
    const prisma = await db();
    while (createdEmails.length) {
      const email = createdEmails.pop() as string;
      await prisma.authUser.deleteMany({ where: { email } });
      await prisma.authVerification.deleteMany({
        where: { identifier: { in: [signInFailureIdentifier(email), passwordResetRequestedIdentifier(email)] } },
      });
    }
  });

  it("refuses the right password after ten wrong ones when the sign-in runs without a request, as the form does", async () => {
    const email = await createLogin();

    for (let attempt = 0; attempt < SIGN_IN_FAILURES_PER_WINDOW; attempt += 1)
      expect(await failureCode(signInDirectly(email, `wrong-${attempt}`))).toBe("INVALID_EMAIL_OR_PASSWORD");

    expect(await failureCode(signInDirectly(email, PASSWORD))).toBe(SIGN_IN_RATE_LIMITED_CODE);
  });

  it("refuses over HTTP although every request names a different forwarded address", async () => {
    const email = await createLogin();

    const statuses: number[] = [];
    for (let attempt = 0; attempt <= SIGN_IN_FAILURES_PER_WINDOW; attempt += 1) {
      const response = await signInOverHttp(email, `wrong-${attempt}`, `198.51.100.${attempt + 1}`);
      statuses.push(response.status);
    }

    expect(statuses.slice(0, SIGN_IN_FAILURES_PER_WINDOW).every((status) => status === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("forgets earlier failures after a successful sign-in", async () => {
    const prisma = await db();
    const email = await createLogin();

    for (let attempt = 0; attempt < SIGN_IN_FAILURES_PER_WINDOW - 1; attempt += 1)
      await failureCode(signInDirectly(email, `wrong-${attempt}`));
    expect(await failureCode(signInDirectly(email, PASSWORD))).toBeUndefined();

    expect(await prisma.authVerification.count({ where: { identifier: signInFailureIdentifier(email) } })).toBe(0);
  });

  it("counts an unknown address the same way, so the answer does not reveal whether the account exists", async () => {
    const email = `sign-in-limit-${randomUUID()}@example.test`;
    createdEmails.push(email);

    for (let attempt = 0; attempt < SIGN_IN_FAILURES_PER_WINDOW; attempt += 1)
      expect(await failureCode(signInDirectly(email, "wrong-password"))).toBe("INVALID_EMAIL_OR_PASSWORD");

    expect(await failureCode(signInDirectly(email, "wrong-password"))).toBe(SIGN_IN_RATE_LIMITED_CODE);
  });

  it("stops counting failures that are older than the window", async () => {
    const prisma = await db();
    const email = await createLogin();

    for (let attempt = 0; attempt < SIGN_IN_FAILURES_PER_WINDOW; attempt += 1)
      await failureCode(signInDirectly(email, `wrong-${attempt}`));
    await prisma.authVerification.updateMany({
      where: { identifier: signInFailureIdentifier(email) },
      data: { createdAt: new Date(Date.now() - 16 * 60 * 1000), expiresAt: new Date(Date.now() - 60 * 1000) },
    });

    expect(await failureCode(signInDirectly(email, PASSWORD))).toBeUndefined();
  });

  it("refuses the sixth password reset request for one email when it runs without a request, as the form does", async () => {
    const email = `sign-in-limit-${randomUUID()}@example.test`;
    createdEmails.push(email);
    const requestReset = async () =>
      (await auth()).api.requestPasswordReset({ headers: new Headers({ origin: ORIGIN }), body: { email } });

    for (let request = 0; request < PASSWORD_RESET_REQUESTS_PER_HOUR; request += 1)
      expect(await failureCode(requestReset())).toBeUndefined();

    expect(await failureCode(requestReset())).toBe(PASSWORD_RESET_RATE_LIMITED_CODE);
  });

  it("refuses the sixth password reset request over HTTP although every request names another address", async () => {
    const email = `sign-in-limit-${randomUUID()}@example.test`;
    createdEmails.push(email);
    const { POST } = await import("@/app/api/auth/[...all]/route");
    const { NextRequest } = await import("next/server");

    const statuses: number[] = [];
    for (let request = 0; request <= PASSWORD_RESET_REQUESTS_PER_HOUR; request += 1) {
      const response = await POST(
        new NextRequest(`${ORIGIN}/api/auth/request-password-reset`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: ORIGIN,
            "x-forwarded-for": `198.51.100.${request + 1}`,
          },
          body: JSON.stringify({ email, redirectTo: "/auth/reset-password" }),
        }),
      );
      statuses.push(response.status);
    }

    expect(statuses).toEqual([...Array.from({ length: PASSWORD_RESET_REQUESTS_PER_HOUR }, () => 200), 429]);
  });

  it("allows five password reset requests an hour for one address", async () => {
    const { AuthService } = await import("../auth.service");
    const service = new AuthService({} as never);
    const email = `sign-in-limit-${randomUUID()}@example.test`;
    createdEmails.push(email);

    const admitted: boolean[] = [];
    for (let request = 0; request <= PASSWORD_RESET_REQUESTS_PER_HOUR; request += 1)
      admitted.push(await service.recordPasswordResetRequested(email));

    expect(admitted).toEqual([...Array.from({ length: PASSWORD_RESET_REQUESTS_PER_HOUR }, () => true), false]);
  });
});
