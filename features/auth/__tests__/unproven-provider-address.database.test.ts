import { randomInt, randomUUID } from "node:crypto";

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { localOAuthClients, localOAuthCode, localOAuthRequest } from "@/tests/e2e/local-oauth-provider.mjs";

const requestContext = vi.hoisted(() => {
  process.env.AZURE_AD_CLIENT_ID = "e2e-local-microsoft-client";
  process.env.AZURE_AD_CLIENT_SECRET = "e2e-local-microsoft-secret";
  return { headers: new Headers() };
});

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(requestContext.headers),
  cookies: () =>
    Promise.resolve({ get: () => undefined, getAll: () => [], set: () => undefined, delete: () => undefined }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => {
    const translate = (key: string) => key;
    return Promise.resolve(Object.assign(translate, { raw: translate }));
  },
}));

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

const BASE_URL = "http://localhost:4000";
const MICROSOFT_KEYS_URL = "https://login.microsoftonline.com/common/discovery/v2.0/keys";
const MICROSOFT_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const SIGNING_KEY = { alg: "RS256", kid: "local-signing-key" };

type Identity = {
  sub: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  claims?: Record<string, unknown>;
};

describeDatabase("sign-in with an address Microsoft does not vouch for, on PostgreSQL", { timeout: 120_000 }, () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const company = randomUUID();
  const role = randomUUID();
  const admin = randomUUID();
  const colleague = { userId: randomUUID(), email: `colleague-${randomUUID()}@example.invalid` };
  const passwordColleague = { userId: randomUUID(), email: `password-${randomUUID()}@example.invalid` };
  const existing = { authUserId: randomUUID(), email: `existing-${randomUUID()}@example.invalid` };
  const newcomer = `newcomer-${randomUUID()}@example.invalid`;
  const claimed = `claimed-${randomUUID()}@example.invalid`;
  const emails = [colleague.email, passwordColleague.email, existing.email, newcomer, claimed];
  const signingKeys = generateKeyPair(SIGNING_KEY.alg);
  let intent = "";

  async function post(path: string, body: unknown) {
    const { auth } = await import("@/features/auth/better-auth");
    return auth.handler(
      new Request(`${BASE_URL}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE_URL },
        body: JSON.stringify(body),
      }),
    );
  }

  async function microsoftToken({ sub, email, name }: Identity) {
    const { privateKey } = await signingKeys;
    return new SignJWT({ email, name, tid: MICROSOFT_TENANT })
      .setProtectedHeader(SIGNING_KEY)
      .setIssuer(`https://login.microsoftonline.com/${MICROSOFT_TENANT}/v2.0`)
      .setAudience(localOAuthClients.microsoft.id)
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
  }

  async function microsoftKeys() {
    const { publicKey } = await signingKeys;
    return Response.json({ keys: [{ ...(await exportJWK(publicKey)), ...SIGNING_KEY }] });
  }

  async function microsoftSignIn(identity: Identity) {
    const { auth } = await import("@/features/auth/better-auth");
    const callbackURL = `/auth/invitation?intent=${encodeURIComponent(intent)}`;
    const started = await post("/api/auth/sign-in/social", {
      provider: "microsoft",
      callbackURL,
      errorCallbackURL: "/auth/signin",
    });
    expect(started.status).toBe(200);
    const authorization = new URL(((await started.json()) as { url: string }).url);
    expect(authorization.searchParams.get("client_id")).toBe(localOAuthClients.microsoft.id);
    const redirectUri = authorization.searchParams.get("redirect_uri") ?? "";

    const callback = new URL(redirectUri);
    callback.searchParams.set("state", authorization.searchParams.get("state") ?? "");
    callback.searchParams.set(
      "code",
      localOAuthCode({
        provider: "microsoft",
        identity,
        codeChallenge: authorization.searchParams.get("code_challenge"),
        redirectUri,
      }),
    );
    const returned = await auth.handler(
      new Request(callback, { headers: { cookie: cookiePairs(started).join("; ") } }),
    );
    const session = cookiePairs(returned).find((pair) => pair.startsWith("app.session_token="));
    return { status: returned.status, location: returned.headers.get("location"), cookie: session ?? null };
  }

  function cookiePairs(response: Response) {
    return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  }

  function identity(email: string, emailVerified: boolean): Identity {
    return { sub: String(randomInt(100_000_000, 999_999_999)), email, name: "Lea Brandt", emailVerified };
  }

  async function logins(email: string) {
    const { rows } = await client.query<{ id: string; emailVerified: boolean }>(
      'SELECT id,"emailVerified" FROM "AuthUser" WHERE email=$1',
      [email],
    );
    return rows;
  }

  async function membershipsIn(email: string) {
    const { rows } = await client.query<{ status: string }>(
      'SELECT status::text FROM "User" WHERE "companyId"=$1 AND email=$2',
      [company, email],
    );
    return rows;
  }

  beforeAll(async () => {
    expect(process.env.AZURE_AD_CLIENT_ID).toBe(localOAuthClients.microsoft.id);
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === MICROSOFT_KEYS_URL) return microsoftKeys();
      const local = localOAuthRequest(input, init);
      if (local) return local;
      throw new Error(`Unexpected outgoing request to ${url}`);
    });
    await client.connect();
    await client.query('INSERT INTO "Company" ("id","name","updatedAt") VALUES ($1,$2,CURRENT_TIMESTAMP)', [
      company,
      "Hoffmann Consulting",
    ]);
    await client.query(
      'INSERT INTO "Subscription" ("id","companyId","status","updatedAt") VALUES ($1,$2,\'active\',CURRENT_TIMESTAMP)',
      [randomUUID(), company],
    );
    await client.query(
      'INSERT INTO "UserRole" ("id","name","isSystemRole","companyId","updatedAt") VALUES ($1,\'Admin\',TRUE,$2,CURRENT_TIMESTAMP)',
      [role, company],
    );
    for (const [userId, email] of [
      [admin, `admin-${randomUUID()}@example.invalid`],
      [colleague.userId, colleague.email],
      [passwordColleague.userId, passwordColleague.email],
    ]) {
      await client.query(
        'INSERT INTO "User" ("id","email","firstName","lastName","companyId","roleId","status","lastActiveAt","onboardingWizardCompletedAt","updatedAt") VALUES ($1,$2,\'Ben\',\'Keller\',$3,$4,\'active\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',
        [userId, email, company, role],
      );
    }
    await client.query(
      'INSERT INTO "AuthUser" ("id","name","email","emailVerified","updatedAt") VALUES ($1,\'Existing Login\',$2,TRUE,CURRENT_TIMESTAMP)',
      [existing.authUserId, existing.email],
    );

    const { runWithTenant } = await import("@/core/decorators/tenant-context");
    const { initializeStarterRecordModel } = await import("@/tests/helpers/record-repository");
    const { createMockUser } = await import("@/tests/helpers/mock-user");
    await runWithTenant(createMockUser({ id: admin, companyId: company, roleId: role }), () =>
      initializeStarterRecordModel(),
    );

    const inviteToken = randomUUID().replaceAll("-", "");
    const inviteExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await client.query(
      'INSERT INTO "InviteToken" ("id","token","companyId","createdById","expiresAt","updatedAt") VALUES ($1,$2,$3,$4,$5,CURRENT_TIMESTAMP)',
      [randomUUID(), inviteToken, company, admin, inviteExpiresAt],
    );
    const { getOnboardingIntentService } = await import("@/core/di");
    intent = getOnboardingIntentService().issueInvitation(inviteToken, inviteExpiresAt) ?? "";
  }, 120_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await client.query('DELETE FROM "AuthUser" WHERE "email"=ANY($1)', [emails]);
    await client.query('DELETE FROM "InviteToken" WHERE "companyId"=$1', [company]);
    await client.query('DELETE FROM "Company" WHERE "id"=$1', [company]);
    await client.end();
  });

  it("creates no login for an unproven address that already has a membership, so the membership stays out of reach", async () => {
    const signedIn = await microsoftSignIn(identity(colleague.email, false));

    expect(signedIn.status).toBe(302);
    expect(signedIn.location).toContain("error=address_not_confirmed");
    expect(signedIn.cookie).toBeNull();
    expect(await logins(colleague.email)).toEqual([]);
  });

  it("answers a posted Microsoft token for that address like the redirect", async () => {
    const response = await post("/api/auth/sign-in/social", {
      provider: "microsoft",
      idToken: { token: await microsoftToken(identity(colleague.email, false)) },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ message: "address not confirmed" });
    expect(cookiePairs(response)).toEqual([]);
    expect(await logins(colleague.email)).toEqual([]);
  });

  it("lets the holder of a membership sign up with a password, signed in only once the address is confirmed", async () => {
    const response = await post("/api/auth/sign-up/email", {
      email: passwordColleague.email,
      name: "Ben Keller",
      password: "CorrectHorseBattery123!",
    });

    expect(response.status).toBe(200);
    expect(cookiePairs(response)).toEqual([]);
    expect(await logins(passwordColleague.email)).toEqual([{ id: expect.any(String), emailVerified: false }]);
  });

  it.each([
    ["without a word about it", {}],
    ["with a claim that is not one of Microsoft's own lists", { email_verified: true }],
  ])("does not link an unproven address to an existing login, %s", async (_, claims) => {
    const signedIn = await microsoftSignIn({ ...identity(existing.email, false), claims });

    expect(signedIn.location).toContain("error=account_not_linked");
    expect(signedIn.cookie).toBeNull();
    const { rows } = await client.query('SELECT 1 FROM "AuthAccount" WHERE "userId"=$1 AND "providerId"=$2', [
      existing.authUserId,
      "microsoft",
    ]);
    expect(rows).toEqual([]);
  });

  it("lets an unproven new address sign in, but neither joins nor registers through the invitation until the code is entered", async () => {
    const signedIn = await microsoftSignIn(identity(newcomer, false));

    expect(signedIn).toMatchObject({ status: 302, cookie: expect.stringMatching(/^app\.session_token=/) });
    expect(await logins(newcomer)).toEqual([{ id: expect.any(String), emailVerified: false }]);
    requestContext.headers = new Headers({ cookie: signedIn.cookie as string });

    const { getJoinWorkspaceInteractor, getRegisterOnboardingProfileInteractor } = await import("@/core/di");
    expect(await getJoinWorkspaceInteractor().invoke({ intent, agreeToTerms: true })).toMatchObject({ ok: false });
    expect(
      await getRegisterOnboardingProfileInteractor().invoke({
        email: newcomer,
        firstName: "Lea",
        lastName: "Brandt",
        avatarUrl: null,
        agreeToTerms: true,
        onboardingIntent: intent,
      }),
    ).toEqual({ redirect: `/auth/verify-email?intent=${encodeURIComponent(intent)}` });
    expect(await membershipsIn(newcomer)).toEqual([]);

    await client.query('UPDATE "AuthUser" SET "emailVerified"=TRUE WHERE email=$1', [newcomer]);
    expect(
      await getRegisterOnboardingProfileInteractor().invoke({
        email: newcomer,
        firstName: "Lea",
        lastName: "Brandt",
        avatarUrl: null,
        agreeToTerms: true,
        onboardingIntent: intent,
      }),
    ).toMatchObject({ ok: true, data: { redirectTo: "/auth/pending" } });
    expect(await membershipsIn(newcomer)).toEqual([{ status: "pendingAuthorization" }]);
  });

  it("closes a login made with an unproven address to that Microsoft account once a sign-in link proves the address", async () => {
    const { auth } = await import("@/features/auth/better-auth");
    const { AuthService } = await import("@/features/auth/auth.service");
    const links: string[] = [];
    const send = vi.spyOn(AuthService.prototype, "sendMagicLinkEmail").mockImplementation(({ url }) => {
      links.push(url);
      return Promise.resolve();
    });
    const signedInWith = (cookie: string | null) =>
      auth.api.getSession({ headers: new Headers({ cookie: cookie ?? "" }) });
    const unproven = identity(claimed, false);
    const first = await microsoftSignIn(unproven);
    expect(await signedInWith(first.cookie)).toMatchObject({ user: { email: claimed, emailVerified: false } });

    await auth.api.signInMagicLink({ body: { email: claimed, name: claimed }, headers: new Headers() });
    const opened = await auth.handler(new Request(links[0] ?? ""));
    send.mockRestore();
    const ownerCookie = cookiePairs(opened).find((pair) => pair.startsWith("app.session_token=")) ?? null;

    expect(await signedInWith(ownerCookie)).toMatchObject({ user: { email: claimed, emailVerified: true } });
    expect(await signedInWith(first.cookie)).toBeNull();
    expect(await microsoftSignIn(unproven)).toMatchObject({
      location: expect.stringContaining("error=account_not_linked"),
      cookie: null,
    });
  });

  it("still creates the login when Microsoft vouches for the address of an existing membership", async () => {
    const signedIn = await microsoftSignIn(identity(colleague.email, true));

    expect(signedIn).toMatchObject({ status: 302, cookie: expect.stringMatching(/^app\.session_token=/) });
    expect(await logins(colleague.email)).toEqual([{ id: expect.any(String), emailVerified: true }]);
  });
});
