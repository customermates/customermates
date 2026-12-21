import { randomInt, randomUUID } from "node:crypto";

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

type Identity = { sub: string; email: string; name: string; emailVerified?: boolean };

describeDatabase("sign-in with an address Microsoft does not vouch for, on PostgreSQL", { timeout: 120_000 }, () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const company = randomUUID();
  const role = randomUUID();
  const admin = randomUUID();
  const colleague = { userId: randomUUID(), email: `colleague-${randomUUID()}@example.invalid` };
  const existing = { authUserId: randomUUID(), email: `existing-${randomUUID()}@example.invalid` };
  const newcomer = `newcomer-${randomUUID()}@example.invalid`;
  const emails = [colleague.email, existing.email, newcomer];
  let intent = "";

  async function microsoftSignIn(identity: Identity) {
    const { auth } = await import("@/features/auth/better-auth");
    const callbackURL = `/auth/invitation?intent=${encodeURIComponent(intent)}`;
    const started = await auth.handler(
      new Request(`${BASE_URL}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE_URL },
        body: JSON.stringify({ provider: "microsoft", callbackURL, errorCallbackURL: "/auth/signin" }),
      }),
    );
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
      const local = localOAuthRequest(input, init);
      if (local) return local;
      throw new Error(`Unexpected outgoing request to ${String(input instanceof Request ? input.url : input)}`);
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

  it("does not link an unproven address to an existing login", async () => {
    const signedIn = await microsoftSignIn(identity(existing.email, false));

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

  it("still creates the login when Microsoft vouches for the address of an existing membership", async () => {
    const signedIn = await microsoftSignIn(identity(colleague.email, true));

    expect(signedIn).toMatchObject({ status: 302, cookie: expect.stringMatching(/^app\.session_token=/) });
    expect(await logins(colleague.email)).toEqual([{ id: expect.any(String), emailVerified: true }]);
  });
});
