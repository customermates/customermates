import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { PermissionService } from "@/core/base/permission.service";
import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import {
  EMAIL_CODE_ALLOWED_ATTEMPTS,
  EMAIL_CODE_SENDS_PER_HOUR,
  emailCodeSentIdentifier,
} from "@/features/auth/email-code";
import { MAGIC_LINK_REQUESTS_PER_HOUR, magicLinkIssuedIdentifier } from "@/features/auth/magic-link-limit";
import { PENDING_SIGNUP_COOKIE_NAME, pendingSignup, rememberPendingSignup } from "@/features/auth/pending-signup";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { PrismaUserRepo } from "@/features/user/prisma-user.repository";

const state = vi.hoisted(() => ({
  codes: [] as { to: string; code: string }[],
  links: [] as { to: string; url: string }[],
  mailFails: false,
  mailConfigured: true,
  captureException: vi.fn(),
  requestHeaders: new Headers(),
  cookies: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(state.requestHeaders),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (state.cookies.has(name) ? { name, value: state.cookies.get(name) } : undefined),
      getAll: () => [...state.cookies].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string) => {
        state.cookies.set(name, value);
      },
      delete: (name: string) => {
        state.cookies.delete(name);
      },
    }),
}));
vi.mock("@/core/di", async () => {
  const { AuthService } = await import("../auth.service");
  const { PrismaPasskeyRepo } = await import("@/features/passkey/prisma-passkey.repository");
  const service = new AuthService({} as never);
  return {
    getPasskeyRepo: () => new PrismaPasskeyRepo(),
    getAuthService: () => ({
      signInAttemptsExhausted: (email: string) => service.signInAttemptsExhausted(email),
      recordSignInFailure: (email: string) => service.recordSignInFailure(email),
      clearSignInFailures: (email: string) => service.clearSignInFailures(email),
      revokeOauthConsents: (userId: string) => service.revokeOauthConsents(userId),
      revokeMcpAuthorizationCodes: (userId: string) => service.revokeMcpAuthorizationCodes(userId),
      sendVerificationCodeEmail: (args: { to: string; code: string }) => {
        if (state.mailFails) return Promise.reject(new Error("the mail provider is down"));
        state.codes.push(args);
        return Promise.resolve();
      },
      recordMagicLinkIssued: (email: string) => service.recordMagicLinkIssued(email),
      sendMagicLinkEmail: (args: { to: string; url: string }) => {
        if (state.mailFails) return Promise.reject(new Error("the mail provider is down"));
        state.links.push(args);
        return Promise.resolve();
      },
    }),
  };
});
vi.mock("@/core/observability/server", () => ({ captureException: state.captureException }));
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
const PASSWORD = "SignupHorse123!";
const OTHER_PASSWORD = "OtherHorse123!";
const HOUR_MS = 60 * 60 * 1000;
const createdEmails: string[] = [];

type Account = { email: string; userId: string };
type BrowserCookies = Map<string, string>;

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

async function auth() {
  return (await import("@/features/auth/better-auth")).auth;
}

async function service() {
  const { AuthService } = await import("../auth.service");
  return new AuthService({ isConfigured: () => state.mailConfigured } as never);
}

async function verifyInteractor() {
  const { VerifyEmailCodeInteractor } = await import("../verify-email-code.interactor");
  return new VerifyEmailCodeInteractor(await service());
}

async function http(path: string, init: RequestInit = {}) {
  return (await auth()).handler(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { "content-type": "application/json", origin: ORIGIN, ...(init.headers ?? {}) },
    }),
  );
}

function sessionCookie(response: Response): string {
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

function codesFor(email: string): string[] {
  return state.codes.filter((sent) => sent.to === email).map((sent) => sent.code);
}

function linksFor(email: string): string[] {
  return state.links.filter((sent) => sent.to === email).map((sent) => sent.url);
}

function latestCodeFor(email: string): string {
  const code = codesFor(email).at(-1);
  if (!code) throw new Error(`no confirmation code was sent to ${email}`);
  return code;
}

function wrongCodeFor(email: string): string {
  return latestCodeFor(email) === "000000" ? "111111" : "000000";
}

function inBrowser(cookies: BrowserCookies) {
  const cookie = [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
  state.cookies = cookies;
  state.requestHeaders = new Headers({ origin: ORIGIN, ...(cookie ? { cookie } : {}) });
}

async function enterCodeIn(browser: BrowserCookies, code: string) {
  inBrowser(browser);
  return (await verifyInteractor()).invoke({ code });
}

async function askForNewCodeIn(browser: BrowserCookies) {
  const { ResendVerificationEmailInteractor } = await import("../resend-verification-email.interactor");
  inBrowser(browser);
  return new ResendVerificationEmailInteractor(await service()).invoke();
}

async function signUpIn(
  browser: BrowserCookies,
  email: string,
  { password = PASSWORD, onboardingIntent }: { password?: string; onboardingIntent?: string } = {},
) {
  const { SignUpWithEmailInteractor } = await import("../sign-up-with-email.interactor");
  const invitations = { resolve: (intent: string) => Promise.resolve({ intent, status: "valid", type: "invitation" }) };
  const logins = new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo());
  inBrowser(browser);
  return new SignUpWithEmailInteractor(await service(), invitations as never, logins).invoke({
    email,
    password,
    ...(onboardingIntent ? { onboardingIntent } : {}),
  });
}

async function enterCode(code: string, signedUpAs?: Account) {
  const browser: BrowserCookies = new Map();
  inBrowser(browser);
  if (signedUpAs) await rememberPendingSignup({ email: signedUpAs.email, authUserId: signedUpAs.userId });
  return enterCodeIn(browser, code);
}

async function rememberedIn(browser: BrowserCookies) {
  inBrowser(browser);
  return pendingSignup();
}

function readableIn(value: string): string {
  return [value, ...value.split(".").map((part) => Buffer.from(part, "base64url").toString("utf8"))].join(" ");
}

function newAddress() {
  const email = `code-${randomUUID()}@example.test`;
  createdEmails.push(email);
  return email;
}

async function signUp(): Promise<Account> {
  const prisma = await db();
  const email = newAddress();
  const response = await http("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, name: email, password: PASSWORD }),
  });
  expect(response.status).toBe(200);
  expect(sessionCookie(response)).not.toContain("session_token");
  const user = await prisma.authUser.findFirst({ where: { email } });
  return { email, userId: user?.id ?? "" };
}

async function addSession(email: string, expiresInMs: number) {
  const prisma = await db();
  const { id: userId } = await prisma.authUser.findUniqueOrThrow({ where: { email } });
  await prisma.authSession.create({
    data: { id: randomUUID(), token: randomUUID(), userId, expiresAt: new Date(Date.now() + expiresInMs) },
  });
}

async function emailVerified(userId: string) {
  const prisma = await db();
  return (await prisma.authUser.findUnique({ where: { id: userId } }))?.emailVerified;
}

async function confirmed(email: string) {
  const prisma = await db();
  return (await prisma.authUser.findFirst({ where: { email } }))?.emailVerified;
}

async function openLatestLinkFor(email: string) {
  const link = new URL(linksFor(email).at(-1) ?? "");
  return http(`${link.pathname}${link.search}`, { method: "GET" });
}

async function passwordSignIn(email: string, password = PASSWORD) {
  return http("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
}

describeDatabase("email confirmation code against the database", { timeout: 120_000 }, () => {
  afterEach(async () => {
    const prisma = await db();
    while (createdEmails.length) {
      const email = createdEmails.pop() as string;
      const users = await prisma.authUser.findMany({ where: { email }, select: { id: true } });
      await prisma.apikey.deleteMany({ where: { referenceId: { in: users.map((user) => user.id) } } });
      await prisma.authUser.deleteMany({ where: { email } });
      await prisma.authVerification.deleteMany({
        where: {
          identifier: {
            in: [`email-verification-otp-${email}`, emailCodeSentIdentifier(email), magicLinkIssuedIdentifier(email)],
          },
        },
      });
    }
    state.codes = [];
    state.links = [];
    state.mailFails = false;
    state.mailConfigured = true;
    state.captureException.mockClear();
    state.requestHeaders = new Headers();
    state.cookies = new Map();
  });

  it("emails a 6-digit code after a password sign-up and stores only its hash", async () => {
    const prisma = await db();
    const account = await signUp();

    const code = latestCodeFor(account.email);
    const stored = await prisma.authVerification.findFirst({
      where: { identifier: `email-verification-otp-${account.email}` },
    });

    expect(code).toMatch(/^\d{6}$/);
    expect(state.codes.filter((sent) => sent.to === account.email)).toHaveLength(1);
    expect(stored?.value).not.toContain(code);
    expect(stored?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000 + 5_000);
    expect(await emailVerified(account.userId)).toBe(false);
  });

  it("confirms the address in the browser that signed up, signs it in and keeps its password", async () => {
    const prisma = await db();
    const account = await signUp();
    expect((await passwordSignIn(account.email)).status).toBe(401);

    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({ ok: true });

    expect(await emailVerified(account.userId)).toBe(true);
    expect(await prisma.authSession.count({ where: { userId: account.userId } })).toBe(1);
    expect(state.cookies.has(PENDING_SIGNUP_COOKIE_NAME)).toBe(false);
    expect(await prisma.authAccount.count({ where: { userId: account.userId, providerId: "credential" } })).toBe(1);
    expect((await passwordSignIn(account.email)).status).toBe(200);
  });

  it("lets nobody else confirm the account: no pending sign-up, or another one, gets nowhere with the code", async () => {
    const prisma = await db();
    const owner = await signUp();
    const bystander = await signUp();
    const ownerCode = latestCodeFor(owner.email);

    await expect(enterCode(ownerCode)).resolves.toEqual({ ok: false, error: "signedOut" });
    await expect(enterCode(ownerCode, bystander)).resolves.toMatchObject({ ok: false });

    expect(await emailVerified(owner.userId)).toBe(false);
    expect(await emailVerified(bystander.userId)).toBe(false);
    expect(await prisma.authAccount.count({ where: { userId: owner.userId, providerId: "credential" } })).toBe(1);

    await expect(enterCode(ownerCode, owner)).resolves.toEqual({ ok: true });
    expect(await emailVerified(owner.userId)).toBe(true);
  });

  it("checks no code without a session for an unconfirmed account that is not a fresh sign-up", async () => {
    const prisma = await db();
    const account = await signUp();
    await prisma.authUser.update({
      where: { id: account.userId },
      data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });

    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({
      ok: false,
      error: "invalid",
    });
    expect(await emailVerified(account.userId)).toBe(false);
  });

  it("confirms a sign-up only in the browser that made it, although another one signed up with the same address", async () => {
    const email = newAddress();
    const first: BrowserCookies = new Map();
    const second: BrowserCookies = new Map();
    await expect(signUpIn(first, email)).resolves.toEqual({ redirect: "/auth/verify-email" });
    await expect(signUpIn(second, email, { password: OTHER_PASSWORD })).resolves.toEqual({
      redirect: "/auth/verify-email",
    });
    const code = latestCodeFor(email);

    await expect(enterCodeIn(second, code)).resolves.toEqual({ ok: false, error: "invalid" });
    expect((await passwordSignIn(email)).status).toBe(401);
    expect((await passwordSignIn(email, OTHER_PASSWORD)).status).toBe(401);

    await expect(enterCodeIn(first, code)).resolves.toEqual({ ok: true });
    expect((await passwordSignIn(email)).status).toBe(200);
  });

  it("refuses the code of a newer login with the same address in the browser that made an earlier one", async () => {
    const prisma = await db();
    const email = newAddress();
    const first: BrowserCookies = new Map();
    await signUpIn(first, email);
    await prisma.authUser.deleteMany({ where: { email } });
    await signUpIn(new Map(), email, { password: OTHER_PASSWORD });

    await expect(enterCodeIn(first, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "invalid" });
    expect(await confirmed(email)).toBe(false);
  });

  it("takes an address on its own for no sign-up: no code is checked and nothing is mailed", async () => {
    const email = newAddress();
    await signUpIn(new Map(), email);
    const browser: BrowserCookies = new Map([[PENDING_SIGNUP_COOKIE_NAME, email]]);
    await expect(rememberedIn(browser)).resolves.toBeNull();

    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "signedOut" });
    await expect(askForNewCodeIn(browser)).resolves.toEqual({ ok: false, error: "signedOut" });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 1, links: 0 });
    expect(await confirmed(email)).toBe(false);
  });

  it("remembers every sign-up alike, whether or not the address had a login before", async () => {
    const account = await signUp();
    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({ ok: true });

    const values: string[] = [];
    for (const email of [newAddress(), account.email]) {
      const browser: BrowserCookies = new Map();
      for (const password of [PASSWORD, OTHER_PASSWORD]) {
        await signUpIn(browser, email, { password });
        const value = browser.get(PENDING_SIGNUP_COOKIE_NAME) ?? "";
        const remembered = await rememberedIn(browser);
        expect(remembered).toEqual({ email, authUserId: expect.any(String) });
        expect(readableIn(value)).not.toContain(email);
        expect(readableIn(value)).not.toContain(remembered?.authUserId);
        values.push(value);
      }
    }
    expect(new Set(values).size).toBe(values.length);
    expect(new Set(values.map((value) => value.length)).size).toBe(1);
  });

  it("mails a new code to the browser that made the sign-up and a sign-in link to any other", async () => {
    const email = newAddress();
    const first: BrowserCookies = new Map();
    const second: BrowserCookies = new Map();
    await signUpIn(first, email);
    await signUpIn(second, email, { password: OTHER_PASSWORD });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 1, links: 1 });

    await expect(askForNewCodeIn(second)).resolves.toEqual({ ok: true });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 1, links: 2 });
    await expect(askForNewCodeIn(first)).resolves.toEqual({ ok: true });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 2, links: 2 });

    await expect(enterCodeIn(second, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "invalid" });
    await expect(enterCodeIn(first, latestCodeFor(email))).resolves.toEqual({ ok: true });
  });

  it("ends the sign-up of the first browser once the address is confirmed by link in another", async () => {
    const email = newAddress();
    const first: BrowserCookies = new Map();
    await signUpIn(first, email);
    await signUpIn(new Map(), email, { password: OTHER_PASSWORD });
    expect((await openLatestLinkFor(email)).status).toBe(302);
    expect(await confirmed(email)).toBe(true);

    await expect(enterCodeIn(first, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "invalid" });
    await expect(askForNewCodeIn(first)).resolves.toEqual({ ok: true });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 1, links: 2 });
  });

  it("answers every request for a new code alike, whichever browser asks and whether or not the mail goes out", async () => {
    const own = newAddress();
    const ownBrowser: BrowserCookies = new Map();
    await signUpIn(ownBrowser, own);

    const waiting = newAddress();
    const waitingBrowser: BrowserCookies = new Map();
    await signUpIn(new Map(), waiting);
    await signUpIn(waitingBrowser, waiting, { password: OTHER_PASSWORD });

    const account = await signUp();
    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({ ok: true });
    const accountBrowser: BrowserCookies = new Map();
    await signUpIn(accountBrowser, account.email, { password: OTHER_PASSWORD });

    for (const browser of [ownBrowser, waitingBrowser, accountBrowser]) {
      const answers = [];
      for (let ask = 0; ask <= EMAIL_CODE_SENDS_PER_HOUR; ask++) {
        state.mailFails = ask === 1;
        answers.push(await askForNewCodeIn(browser));
      }
      expect(answers).toEqual([
        ...Array.from({ length: EMAIL_CODE_SENDS_PER_HOUR }, () => ({ ok: true })),
        { ok: false, error: "rateLimited" },
      ]);
    }
  });

  it("takes the hourly limit for sign-in links as an ordinary answer, not as an error to report", async () => {
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(new Map(), email);
    await signUpIn(browser, email, { password: OTHER_PASSWORD });

    for (let ask = 0; ask < EMAIL_CODE_SENDS_PER_HOUR; ask++)
      await expect(askForNewCodeIn(browser)).resolves.toEqual({ ok: true });

    expect(linksFor(email)).toHaveLength(MAGIC_LINK_REQUESTS_PER_HOUR);
    expect(state.captureException).not.toHaveBeenCalled();
  });

  it("keeps the login of a browser that submits the form twice and follows its latest way back", async () => {
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(browser, email);
    const code = latestCodeFor(email);
    const first = await rememberedIn(browser);
    await signUpIn(browser, email, { password: OTHER_PASSWORD, onboardingIntent: "signed.intent" });
    await expect(rememberedIn(browser)).resolves.toEqual({
      ...first,
      callbackURL: "/auth/invitation?intent=signed.intent",
    });

    await expect(enterCodeIn(browser, code)).resolves.toEqual({ ok: true });
    expect((await passwordSignIn(email)).status).toBe(200);
  });

  it("remembers the new login of a browser whose earlier one with the same address is gone", async () => {
    const prisma = await db();
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(browser, email);
    await prisma.authUser.deleteMany({ where: { email } });
    await signUpIn(browser, email, { password: OTHER_PASSWORD });

    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: true });
    expect((await passwordSignIn(email, OTHER_PASSWORD)).status).toBe(200);
  });

  it("no longer counts a login older than an hour as the sign-up of the browser that made it", async () => {
    const prisma = await db();
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(browser, email);
    await prisma.authUser.updateMany({
      where: { email },
      data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });
    const first = await rememberedIn(browser);
    await signUpIn(browser, email, { password: OTHER_PASSWORD });

    expect((await rememberedIn(browser))?.authUserId).not.toBe(first?.authUserId);
    await expect(askForNewCodeIn(browser)).resolves.toEqual({ ok: true });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 1, links: 2 });
    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "invalid" });
    expect(await confirmed(email)).toBe(false);

    expect((await openLatestLinkFor(email)).status).toBe(302);
    expect(await confirmed(email)).toBe(true);
  });

  it("gives every sign-up its own login and code on a server that writes its codes to the log", async () => {
    state.mailConfigured = false;
    const email = newAddress();
    const first: BrowserCookies = new Map();
    const second: BrowserCookies = new Map();
    await signUpIn(first, email);
    await addSession(email, -HOUR_MS);
    await signUpIn(second, email, { password: OTHER_PASSWORD });
    expect({ codes: codesFor(email).length, links: linksFor(email).length }).toEqual({ codes: 2, links: 0 });

    await expect(enterCodeIn(first, latestCodeFor(email))).resolves.toEqual({ ok: false, error: "invalid" });
    expect(await confirmed(email)).toBe(false);
    await expect(enterCodeIn(second, latestCodeFor(email))).resolves.toEqual({ ok: true });
    expect((await passwordSignIn(email)).status).toBe(401);
    expect((await passwordSignIn(email, OTHER_PASSWORD)).status).toBe(200);
  });

  it("replaces no login there that is confirmed, signed in, made by a provider or a member's", async () => {
    state.mailConfigured = false;
    const prisma = await db();
    const confirmedLogin = await signUp();
    await expect(enterCode(latestCodeFor(confirmedLogin.email), confirmedLogin)).resolves.toEqual({ ok: true });
    await prisma.authSession.deleteMany({ where: { userId: confirmedLogin.userId } });
    const signedInLogin = await signUp();
    await addSession(signedInLogin.email, HOUR_MS);
    const providerLogin = await signUp();
    await prisma.authAccount.create({
      data: { id: randomUUID(), accountId: randomUUID(), providerId: "microsoft", userId: providerLogin.userId },
    });
    const memberLogin = await signUp();
    const workspace = await runWithoutTenant(async () => {
      const company = await prisma.company.create({ data: {} });
      await prisma.user.create({
        data: { email: memberLogin.email, firstName: "Ben", lastName: "Keller", companyId: company.id },
      });
      return company;
    });

    try {
      for (const { email, userId } of [confirmedLogin, signedInLogin, providerLogin, memberLogin]) {
        await signUpIn(new Map(), email, { password: OTHER_PASSWORD });
        expect(await prisma.authUser.findUnique({ where: { email }, select: { id: true } })).toEqual({ id: userId });
      }
    } finally {
      await runWithoutTenant(() => prisma.company.delete({ where: { id: workspace.id } }));
    }
  });

  it("follows a browser that signs up again with another address", async () => {
    const mistyped = newAddress();
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(browser, mistyped);
    await signUpIn(browser, email);

    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: true });
    expect(await confirmed(email)).toBe(true);
    expect(await confirmed(mistyped)).toBe(false);
  });

  it("confirms a sign-up through an invitation with its code", async () => {
    const email = newAddress();
    const browser: BrowserCookies = new Map();

    await expect(signUpIn(browser, email, { onboardingIntent: "signed.intent" })).resolves.toEqual({
      redirect: "/auth/verify-email?intent=signed.intent",
    });
    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: true });
    expect(await confirmed(email)).toBe(true);
  });

  it("leads back to the invitation with a sign-in link mailed instead of a new code", async () => {
    const email = newAddress();
    const browser: BrowserCookies = new Map();
    await signUpIn(new Map(), email);
    await signUpIn(browser, email, { password: OTHER_PASSWORD, onboardingIntent: "signed.intent" });
    await expect(askForNewCodeIn(browser)).resolves.toEqual({ ok: true });

    expect(linksFor(email).map((link) => new URL(link).searchParams.get("callbackURL"))).toEqual([
      "/auth/invitation?intent=signed.intent",
      "/auth/invitation?intent=signed.intent",
    ]);
  });

  it("confirms the login of a signed-in browser with the code mailed to it", async () => {
    const prisma = await db();
    const email = newAddress();
    await signUpIn(new Map(), email);
    await prisma.authUser.updateMany({ where: { email }, data: { emailVerified: true } });
    const [name, value] = sessionCookie(await passwordSignIn(email)).split("=");
    await prisma.authUser.updateMany({ where: { email }, data: { emailVerified: false } });
    const browser: BrowserCookies = new Map([[name, decodeURIComponent(value)]]);

    await expect(askForNewCodeIn(browser)).resolves.toEqual({ ok: true });
    expect(codesFor(email)).toHaveLength(2);
    await expect(enterCodeIn(browser, latestCodeFor(email))).resolves.toEqual({ ok: true });
    expect(await confirmed(email)).toBe(true);
  });

  it(`refuses a wrong code and, after ${EMAIL_CODE_ALLOWED_ATTEMPTS} wrong tries, the right one too`, async () => {
    const account = await signUp();
    const wrong = wrongCodeFor(account.email);

    for (let attempt = 0; attempt < EMAIL_CODE_ALLOWED_ATTEMPTS; attempt++)
      await expect(enterCode(wrong, account)).resolves.toEqual({ ok: false, error: "invalid" });

    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({
      ok: false,
      error: "tooManyAttempts",
    });
    expect(await emailVerified(account.userId)).toBe(false);
  });

  it("refuses an expired code", async () => {
    const prisma = await db();
    const account = await signUp();
    await prisma.authVerification.updateMany({
      where: { identifier: `email-verification-otp-${account.email}` },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    await expect(enterCode(latestCodeFor(account.email), account)).resolves.toEqual({
      ok: false,
      error: "expired",
    });
    expect(await emailVerified(account.userId)).toBe(false);
  });

  it("replaces the earlier code when a new one is sent", async () => {
    const account = await signUp();
    const first = latestCodeFor(account.email);

    await expect((await service()).sendVerificationCode(account.email)).resolves.toBe("sent");
    const second = latestCodeFor(account.email);

    if (first !== second) await expect(enterCode(first, account)).resolves.toEqual({ ok: false, error: "invalid" });
    await expect(enterCode(second, account)).resolves.toEqual({ ok: true });
  });

  it(`sends at most ${EMAIL_CODE_SENDS_PER_HOUR} new codes per address in an hour, keeping the last code valid`, async () => {
    const account = await signUp();
    const authService = await service();

    for (let send = 0; send < EMAIL_CODE_SENDS_PER_HOUR; send++)
      await expect(authService.sendVerificationCode(account.email)).resolves.toBe("sent");
    const lastSent = latestCodeFor(account.email);

    await expect(authService.sendVerificationCode(account.email)).resolves.toBe("rateLimited");
    expect(state.codes.filter((sent) => sent.to === account.email)).toHaveLength(EMAIL_CODE_SENDS_PER_HOUR + 1);
    await expect(enterCode(lastSent, account)).resolves.toEqual({ ok: true });
  });

  it("closes every raw code endpoint, so codes are only sent and checked through the session-bound server actions", async () => {
    const account = await signUp();
    const code = latestCodeFor(account.email);
    const headers = {};
    const requests: [string, Record<string, unknown>][] = [
      ["/api/auth/email-otp/verify-email", { email: account.email, otp: code }],
      ["/api/auth/email-otp/check-verification-otp", { email: account.email, otp: code, type: "email-verification" }],
      ["/api/auth/email-otp/send-verification-otp", { email: account.email, type: "email-verification" }],
      ["/api/auth/send-verification-email", { email: account.email }],
      ["/api/auth/sign-in/email-otp", { email: account.email, otp: code }],
      ["/api/auth/forget-password/email-otp", { email: account.email }],
      ["/api/auth/email-otp/reset-password", { email: account.email, otp: code, password: "OtherHorse123!" }],
    ];

    for (const [path, body] of requests) {
      const response = await http(path, { method: "POST", body: JSON.stringify(body), headers });
      expect(response.status, path).toBe(404);
    }
    expect(state.codes.filter((sent) => sent.to === account.email)).toHaveLength(1);
    expect(await emailVerified(account.userId)).toBe(false);
  });

  it("sends an old confirmation link to the code page, keeping its invitation, and changes nothing on the account", async () => {
    const prisma = await db();
    const account = await signUp();
    const { createEmailVerificationToken } = await import("better-auth/api");
    const context = await (await auth()).$context;
    const token = await createEmailVerificationToken(context.secret, account.email, undefined, 60 * 60);
    const callbackURL = encodeURIComponent("/auth/verify-email?verified=1&intent=signed.intent");

    const opened = await http(`/api/auth/verify-email?token=${token}&callbackURL=${callbackURL}`, { method: "GET" });

    expect(opened.status).toBe(302);
    expect(opened.headers.get("location")).toBe("/auth/verify-email?link=retired&intent=signed.intent");

    expect(await emailVerified(account.userId)).toBe(false);
    expect(await prisma.authAccount.count({ where: { userId: account.userId, providerId: "credential" } })).toBe(1);
    await expect((await auth()).api.verifyEmail({ query: { token } })).rejects.toMatchObject({
      body: { code: "VERIFICATION_LINK_RETIRED" },
    });
    expect(await emailVerified(account.userId)).toBe(false);
  });
});
