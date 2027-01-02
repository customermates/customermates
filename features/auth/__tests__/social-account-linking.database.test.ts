import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;
const createdUserIds: string[] = [];
const createdClientIds: string[] = [];

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

async function seedUser(options: { emailVerified: boolean }) {
  const prisma = await db();
  const id = randomUUID();
  const email = `link-${id}@example.test`;
  const createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const clientId = `client-${id}`;

  await prisma.authUser.create({
    data: { id, email, name: email, emailVerified: options.emailVerified, createdAt, updatedAt: createdAt },
  });
  createdUserIds.push(id);

  await prisma.authAccount.create({
    data: {
      id: randomUUID(),
      userId: id,
      providerId: "credential",
      accountId: id,
      password: "hashed-password",
      createdAt,
      updatedAt: createdAt,
    },
  });
  await prisma.authAccount.create({
    data: {
      id: randomUUID(),
      userId: id,
      providerId: "microsoft",
      accountId: `entra-${id}`,
      createdAt,
      updatedAt: createdAt,
    },
  });

  const session = await prisma.authSession.create({
    data: {
      id: randomUUID(),
      userId: id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt,
      updatedAt: createdAt,
    },
  });

  await prisma.apikey.create({
    data: { id: randomUUID(), key: `key-${id}`, referenceId: id, createdAt, updatedAt: createdAt },
  });

  await prisma.passkey.create({
    data: { authUserId: id, credentialId: `passkey-${id}`, publicKey: new Uint8Array([1]), name: "Phone", createdAt },
  });

  await prisma.oauthApplication.create({
    data: { id: randomUUID(), name: "Linking client", clientId, redirectUrls: "", type: "public" },
  });
  createdClientIds.push(clientId);
  await prisma.oauthAccessToken.create({
    data: {
      id: randomUUID(),
      accessToken: `access-${id}`,
      refreshToken: `refresh-${id}`,
      accessTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      refreshTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      clientId,
      userId: id,
      scopes: "openid",
    },
  });
  await prisma.oauthConsent.create({
    data: { id: randomUUID(), clientId, userId: id, scopes: "openid", consentGiven: true },
  });

  return { id, email, sessionId: session.id };
}

async function snapshot(userId: string) {
  const prisma = await db();
  const [accounts, sessions, passkeys, apiKeys, tokens, consents, user] = await Promise.all([
    prisma.authAccount.findMany({ where: { userId }, orderBy: { providerId: "asc" } }),
    prisma.authSession.findMany({ where: { userId } }),
    prisma.passkey.count({ where: { authUserId: userId } }),
    prisma.apikey.count({ where: { referenceId: userId } }),
    prisma.oauthAccessToken.count({ where: { userId } }),
    prisma.oauthConsent.count({ where: { userId } }),
    prisma.authUser.findUnique({ where: { id: userId } }),
  ]);

  return {
    providers: accounts.map((account) => account.providerId),
    password: accounts.find((account) => account.providerId === "credential")?.password,
    sessionIds: sessions.map((session) => session.id),
    passkeys,
    apiKeys,
    tokens,
    consents,
    emailVerified: user?.emailVerified,
  };
}

async function linkProvider(args: { email: string; providerSaysVerified: boolean }) {
  const { handleOAuthUserInfo } = await import("better-auth/oauth2");
  const { auth } = await import("@/features/auth/better-auth");
  const context = await auth.$context;
  const sub = randomUUID();

  return handleOAuthUserInfo(
    { context } as never,
    {
      userInfo: {
        id: sub,
        email: args.email,
        emailVerified: args.providerSaysVerified,
        name: "Linking User",
        image: null,
      },
      account: { providerId: "google", accountId: sub, accessToken: "token", idToken: "id-token" },
      callbackURL: "/",
    } as never,
  );
}

async function verifyByLink(email: string) {
  const { createEmailVerificationToken } = await import("better-auth/api");
  const { auth } = await import("@/features/auth/better-auth");
  const context = await auth.$context;
  const token = await createEmailVerificationToken(context.secret, email, undefined, 60 * 60);

  return auth.api.verifyEmail({ query: { token } });
}

async function signInByLink(email: string) {
  const { auth } = await import("@/features/auth/better-auth");
  const { AuthService } = await import("@/features/auth/auth.service");
  let link = "";
  const send = vi.spyOn(AuthService.prototype, "sendMagicLinkEmail").mockImplementation((args) => {
    link = args.url;
    return Promise.resolve();
  });
  const tell = vi.spyOn(AuthService.prototype, "sendAccountAccessRevokedEmail").mockResolvedValue(undefined);
  try {
    await auth.api.signInMagicLink({ body: { email, name: email }, headers: new Headers() });
    await auth.handler(new Request(link));
    return tell.mock.calls.map(([args]) => args.to);
  } finally {
    send.mockRestore();
    tell.mockRestore();
  }
}

async function resetPassword(userId: string) {
  const prisma = await db();
  const { auth } = await import("@/features/auth/better-auth");
  const token = randomUUID();
  await prisma.authVerification.create({
    data: {
      id: randomUUID(),
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  return auth.api.resetPassword({ body: { newPassword: "ReplacementHorse123!", token } });
}

describeDatabase("unverified account access against the database", { timeout: 120_000 }, () => {
  afterEach(async () => {
    const prisma = await db();
    while (createdUserIds.length) {
      const id = createdUserIds.pop() as string;
      await prisma.apikey.deleteMany({ where: { referenceId: id } });
      await prisma.authUser.deleteMany({ where: { id } });
    }
    while (createdClientIds.length) {
      const clientId = createdClientIds.pop() as string;
      await prisma.oauthApplication.deleteMany({ where: { clientId } });
    }
  });

  it("lets a provider-verified address link onto an unverified account and revokes everything it held", async () => {
    const seeded = await seedUser({ emailVerified: false });

    const result = await linkProvider({ email: seeded.email, providerSaysVerified: true });

    expect(result.error).toBeNull();
    expect(result.data?.session).toBeTruthy();
    expect(await snapshot(seeded.id)).toEqual({
      providers: ["google"],
      password: undefined,
      sessionIds: [result.data?.session.id],
      passkeys: 0,
      apiKeys: 0,
      tokens: 0,
      consents: 0,
      emailVerified: true,
    });
  });

  it("keeps everything an already verified account held when a provider links", async () => {
    const seeded = await seedUser({ emailVerified: true });

    const result = await linkProvider({ email: seeded.email, providerSaysVerified: true });

    expect(result.error).toBeNull();
    const after = await snapshot(seeded.id);
    expect(after.providers).toEqual(["credential", "google", "microsoft"]);
    expect(after.password).toBe("hashed-password");
    expect(after.sessionIds).toContain(seeded.sessionId);
    expect(after.sessionIds).toHaveLength(2);
    expect(after).toMatchObject({ passkeys: 1, apiKeys: 1, tokens: 1, consents: 1 });
  });

  it("keeps refusing a provider that does not vouch even once the address is verified", async () => {
    const seeded = await seedUser({ emailVerified: true });

    const result = await linkProvider({ email: seeded.email, providerSaysVerified: false });

    expect(result.error).toBe("account not linked");
    expect((await snapshot(seeded.id)).providers).toEqual(["credential", "microsoft"]);
  });

  it("still refuses a provider that does not vouch for the address", async () => {
    const seeded = await seedUser({ emailVerified: false });

    const result = await linkProvider({ email: seeded.email, providerSaysVerified: false });

    expect(result.error).toBe("account not linked");
    expect(result.data).toBeNull();
    expect((await snapshot(seeded.id)).providers).toEqual(["credential", "microsoft"]);
  });

  it("no longer verifies an address by link, and leaves everything the account holds in place", async () => {
    const seeded = await seedUser({ emailVerified: false });

    await expect(verifyByLink(seeded.email)).rejects.toMatchObject({ body: { code: "VERIFICATION_LINK_RETIRED" } });

    expect(await snapshot(seeded.id)).toEqual({
      providers: ["credential", "microsoft"],
      password: "hashed-password",
      sessionIds: [seeded.sessionId],
      passkeys: 1,
      apiKeys: 1,
      tokens: 1,
      consents: 1,
      emailVerified: false,
    });
  });

  it("revokes standing access when the password of an unverified account is reset", async () => {
    const seeded = await seedUser({ emailVerified: false });

    await resetPassword(seeded.id);

    const after = await snapshot(seeded.id);
    expect(after.password).not.toBe("hashed-password");
    expect(after).toMatchObject({
      sessionIds: [],
      passkeys: 0,
      apiKeys: 0,
      tokens: 0,
      consents: 0,
      emailVerified: false,
    });
  });

  it("deletes the sessions before the passkeys when it revokes unproven access", async () => {
    const { PrismaPasskeyRepo } = await import("@/features/passkey/prisma-passkey.repository");
    const seeded = await seedUser({ emailVerified: false });
    const deletePasskeys = vi
      .spyOn(PrismaPasskeyRepo.prototype, "deletePasskeysOfLogin")
      .mockImplementationOnce(async (userId) => {
        expect((await snapshot(userId)).sessionIds).toEqual([]);
        return 0;
      });

    try {
      await resetPassword(seeded.id);
      expect(deletePasskeys).toHaveBeenCalledExactlyOnceWith(seeded.id);
    } finally {
      deletePasskeys.mockRestore();
    }
  });

  it("leaves a sign-in provider in place when an unverified password is reset, so nobody loses single sign-on", async () => {
    const seeded = await seedUser({ emailVerified: false });

    await resetPassword(seeded.id);

    expect((await snapshot(seeded.id)).providers).toEqual(["credential", "microsoft"]);
  });

  it("ends every session and MCP token of a verified account when its password is reset, but keeps its API keys", async () => {
    const seeded = await seedUser({ emailVerified: true });

    await resetPassword(seeded.id);

    const after = await snapshot(seeded.id);
    expect(after.providers).toEqual(["credential", "microsoft"]);
    expect(after.password).not.toBe("hashed-password");
    expect(after).toMatchObject({
      sessionIds: [],
      passkeys: 1,
      apiKeys: 1,
      tokens: 0,
      consents: 1,
      emailVerified: true,
    });
  });

  it("refuses a password sign-in to an unconfirmed address with the same answer as a wrong password", async () => {
    const prisma = await db();
    const { auth } = await import("@/features/auth/better-auth");
    const context = await auth.$context;
    const unverified = await seedUser({ emailVerified: false });
    const verified = await seedUser({ emailVerified: true });
    const password = "CorrectHorse123!";
    for (const id of [unverified.id, verified.id]) {
      await prisma.authAccount.updateMany({
        where: { userId: id, providerId: "credential" },
        data: { password: await context.password.hash(password) },
      });
    }

    const refused = await auth.api
      .signInEmail({ body: { email: unverified.email, password } })
      .catch((error: unknown) => error);
    const wrong = await auth.api
      .signInEmail({ body: { email: verified.email, password: "WrongHorse123!" } })
      .catch((error: unknown) => error);

    expect(refused).toMatchObject({ statusCode: 401, body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
    expect((refused as { body: unknown }).body).toEqual((wrong as { body: unknown }).body);
    await expect(auth.api.signInEmail({ body: { email: verified.email, password } })).resolves.toMatchObject({
      user: { id: verified.id },
    });
  });

  it("gives no session to a password sign-in whose login is handed over while the password is checked", async () => {
    const prisma = await db();
    const { auth } = await import("@/features/auth/better-auth");
    const context = await auth.$context;
    const seeded = await seedUser({ emailVerified: true });
    const password = "CorrectHorse123!";
    await prisma.authAccount.updateMany({
      where: { userId: seeded.id, providerId: "credential" },
      data: { password: await context.password.hash(password) },
    });
    const createSession = context.internalAdapter.createSession.bind(context.internalAdapter);
    const signingIn = vi.spyOn(context.internalAdapter, "createSession").mockImplementationOnce(async (...args) => {
      await prisma.authAccount.deleteMany({ where: { userId: seeded.id } });
      await prisma.authSession.deleteMany({ where: { userId: seeded.id } });
      return createSession(...args);
    });

    try {
      await auth.api.signInEmail({ body: { email: seeded.email, password } });
      expect(signingIn).toHaveBeenCalledOnce();
    } finally {
      signingIn.mockRestore();
    }

    expect((await snapshot(seeded.id)).sessionIds).toEqual([]);
  });

  it("drops every way in from before the address was proven once a sign-in link proves it, and tells the owner", async () => {
    const seeded = await seedUser({ emailVerified: false });

    const told = await signInByLink(seeded.email);

    const after = await snapshot(seeded.id);
    expect(after).toMatchObject({
      emailVerified: true,
      providers: [],
      passkeys: 0,
      apiKeys: 0,
      tokens: 0,
      consents: 0,
    });
    expect(after.sessionIds).toEqual([expect.not.stringMatching(seeded.sessionId)]);
    expect(told).toEqual([seeded.email]);
  });

  it("ends a session that comes about while the proving link is being opened", async () => {
    const prisma = await db();
    const { auth } = await import("@/features/auth/better-auth");
    const { internalAdapter } = await auth.$context;
    const seeded = await seedUser({ emailVerified: false });
    const lateSession = randomUUID();
    const createSession = internalAdapter.createSession.bind(internalAdapter);
    const opening = vi.spyOn(internalAdapter, "createSession").mockImplementationOnce(async (...args) => {
      await prisma.authSession.create({
        data: {
          id: lateSession,
          userId: seeded.id,
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      return createSession(...args);
    });

    try {
      await signInByLink(seeded.email);
      expect(opening).toHaveBeenCalledOnce();
    } finally {
      opening.mockRestore();
    }

    const after = await snapshot(seeded.id);
    expect(after.sessionIds).toHaveLength(1);
    expect(after.sessionIds).not.toContain(lateSession);
  });

  it("keeps everything a login with a proven address holds when it signs in by link", async () => {
    const seeded = await seedUser({ emailVerified: true });

    const told = await signInByLink(seeded.email);

    const after = await snapshot(seeded.id);
    expect(after).toMatchObject({
      providers: ["credential", "microsoft"],
      passkeys: 1,
      apiKeys: 1,
      tokens: 1,
      consents: 1,
    });
    expect(after.sessionIds).toHaveLength(2);
    expect(after.sessionIds).toContain(seeded.sessionId);
    expect(told).toEqual([]);
  });
});
