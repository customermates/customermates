import { createHash, randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

const REDIRECT_URI = "https://client.example.test/callback";
const createdUserIds: string[] = [];
const createdClientIds: string[] = [];
let workspaceId = "";

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

function challengeFor(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

async function seedUser() {
  const prisma = await db();
  const id = randomUUID();
  await prisma.authUser.create({
    data: { id, email: `consent-${id}@example.test`, name: "Consent User", emailVerified: true },
  });
  createdUserIds.push(id);
  return id;
}

async function seedClient(redirectUrls = REDIRECT_URI) {
  const prisma = await db();
  const clientId = `client-${randomUUID()}`;
  await prisma.oauthApplication.create({
    data: { id: randomUUID(), name: "Consent client", clientId, redirectUrls, type: "public" },
  });
  createdClientIds.push(clientId);
  return clientId;
}

async function seedAuthorizationCode(args: {
  userId: string;
  clientId: string;
  verifier: string;
  requireConsent: boolean;
  expiresInMs?: number;
  redirectURI?: string;
}) {
  const prisma = await db();
  const code = randomUUID();
  await prisma.authVerification.create({
    data: {
      id: randomUUID(),
      identifier: code,
      value: JSON.stringify({
        clientId: args.clientId,
        redirectURI: args.redirectURI ?? REDIRECT_URI,
        scope: ["openid", "offline_access"],
        userId: args.userId,
        authTime: Date.now(),
        requireConsent: args.requireConsent,
        state: "state-123",
        codeChallenge: challengeFor(args.verifier),
        codeChallengeMethod: "s256",
      }),
      expiresAt: new Date(Date.now() + (args.expiresInMs ?? 10 * 60 * 1000)),
    },
  });
  return code;
}

async function postToken(fields: Record<string, string>, format: "form" | "json" = "form") {
  const { auth } = await import("@/features/auth/better-auth");
  return auth.handler(
    new Request("http://localhost:4000/api/auth/mcp/token", {
      method: "POST",
      headers: {
        "content-type": format === "json" ? "application/json" : "application/x-www-form-urlencoded",
      },
      body: format === "json" ? JSON.stringify(fields) : new URLSearchParams(fields),
    }),
  );
}

async function exchange(args: { code: string; clientId: string; verifier: string }, format?: "form" | "json") {
  return postToken(
    {
      grant_type: "authorization_code",
      code: args.code,
      client_id: args.clientId,
      redirect_uri: REDIRECT_URI,
      code_verifier: args.verifier,
    },
    format,
  );
}

async function registerClient(body: Record<string, unknown>) {
  const { auth } = await import("@/features/auth/better-auth");
  const response = await auth.handler(
    new Request("http://localhost:4000/api/auth/mcp/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token_endpoint_auth_method: "none", ...body }),
    }),
  );
  const json = (await response.json()) as Record<string, unknown>;
  if (typeof json.client_id === "string") createdClientIds.push(json.client_id);
  return { status: response.status, json };
}

async function serviceSignedInAs(userId: string | null) {
  const { AuthService } = await import("@/features/auth/auth.service");
  const service = new AuthService({ send: vi.fn() } as never);
  vi.spyOn(service, "getSession").mockResolvedValue(userId ? ({ user: { id: userId } } as never) : null);
  return service;
}

async function codeExists(code: string) {
  const prisma = await db();
  return (await prisma.authVerification.count({ where: { identifier: code } })) === 1;
}

describeDatabase("MCP authorization codes against the database", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const prisma = await db();
    const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
    workspaceId = (await runWithoutTenant(() => prisma.company.create({ data: {} }))).id;
  });

  afterAll(async () => {
    const prisma = await db();
    const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
    await prisma.authVerification.deleteMany({ where: { value: workspaceId } });
    await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: workspaceId } }));
  });

  afterEach(async () => {
    const prisma = await db();
    while (createdUserIds.length) {
      const id = createdUserIds.pop() as string;
      await prisma.oauthAccessToken.deleteMany({ where: { userId: id } });
      await prisma.oauthConsent.deleteMany({ where: { userId: id } });
      await prisma.authVerification.deleteMany({ where: { value: { contains: id } } });
      await prisma.authUser.deleteMany({ where: { id } });
    }
    while (createdClientIds.length) {
      const clientId = createdClientIds.pop() as string;
      await prisma.oauthApplication.deleteMany({ where: { clientId } });
    }
  });

  it("refuses to exchange a code that is still waiting for consent and keeps it pending", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const code = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });

    const response = await exchange({ code, clientId, verifier });
    const json = await exchange({ code, clientId, verifier }, "json");

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
    expect(json.status).toBe(401);
    expect(await json.json()).toMatchObject({ error: "invalid_grant" });
    expect(await codeExists(code)).toBe(true);
  });

  it("refuses a code that never passed the consent decision", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const code = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: false });

    const response = await exchange({ code, clientId, verifier });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("exchanges an approved code once with the matching S256 verifier", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const consentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const service = await serviceSignedInAs(userId);

    const decision = await service.decideMcpConsent({
      consentCode,
      accept: true,
      companyId: workspaceId,
      accountWide: false,
    });
    const callback = new URL(decision?.redirectURI ?? "");
    const code = callback.searchParams.get("code") ?? "";

    expect(callback.origin + callback.pathname).toBe(REDIRECT_URI);
    expect(callback.searchParams.get("state")).toBe("state-123");
    expect(await codeExists(consentCode)).toBe(false);

    const wrongVerifier = await exchange({ code, clientId, verifier: `${verifier}x` });
    expect(wrongVerifier.status).toBe(401);

    const secondConsentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const secondDecision = await service.decideMcpConsent({
      consentCode: secondConsentCode,
      accept: true,
      companyId: workspaceId,
      accountWide: false,
    });
    const secondCode = new URL(secondDecision?.redirectURI ?? "").searchParams.get("code") ?? "";

    const first = await exchange({ code: secondCode, clientId, verifier }, "json");
    expect(first.status).toBe(200);
    const tokens = await first.json();
    expect(tokens).toMatchObject({ token_type: "Bearer", access_token: expect.any(String) });

    const refreshed = await postToken({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(refreshed.status).toBe(200);

    const reused = await exchange({ code: secondCode, clientId, verifier });
    expect(reused.status).toBe(401);

    const prisma = await db();
    expect(await prisma.oauthConsent.count({ where: { userId, clientId, consentGiven: true } })).toBe(1);
    expect(await prisma.oauthAccessToken.count({ where: { userId, clientId } })).toBe(1);
    expect(await prisma.oauthAccessToken.count({ where: { userId, clientId, companyId: workspaceId } })).toBe(1);
  });

  async function approveConnection(userId: string, clientId: string, verifier: string) {
    const consentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const service = await serviceSignedInAs(userId);
    const decision = await service.decideMcpConsent({
      consentCode,
      accept: true,
      companyId: workspaceId,
      accountWide: false,
    });
    return new URL(decision?.redirectURI ?? "").searchParams.get("code") ?? "";
  }

  async function resetPasswordOf(userId: string) {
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
    await auth.api.resetPassword({ body: { newPassword: "ReplacementHorse123!", token } });
  }

  it.each([
    ["confirmed", true],
    ["unconfirmed", false],
  ])("forgets an approved code when the password of a login with a %s address is reset", async (_, emailVerified) => {
    const prisma = await db();
    const userId = await seedUser();
    await prisma.authUser.update({ where: { id: userId }, data: { emailVerified } });
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const code = await approveConnection(userId, clientId, verifier);
    expect(await codeExists(code)).toBe(true);

    await resetPasswordOf(userId);

    expect(await codeExists(code)).toBe(false);
    expect((await exchange({ code, clientId, verifier })).status).toBe(401);
    expect(await prisma.oauthAccessToken.count({ where: { userId } })).toBe(0);
  });

  it("keeps no token when the password is reset while an approved code is being exchanged", async () => {
    const prisma = await db();
    const { auth } = await import("@/features/auth/better-auth");
    const { adapter } = await auth.$context;
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const code = await approveConnection(userId, clientId, verifier);
    const create = adapter.create;
    const writing = vi.spyOn(adapter, "create").mockImplementationOnce((async (data: never) => {
      await resetPasswordOf(userId);
      return create(data);
    }) as never);

    try {
      expect((await exchange({ code, clientId, verifier })).status).toBe(401);
      expect(writing).toHaveBeenCalled();
    } finally {
      writing.mockRestore();
    }

    expect(await prisma.oauthAccessToken.count({ where: { userId } })).toBe(0);
  });

  async function issueTokens(userId: string, clientId: string) {
    const verifier = randomUUID() + randomUUID();
    const code = await approveConnection(userId, clientId, verifier);
    const issued = await exchange({ code, clientId, verifier });
    expect(issued.status).toBe(200);
    return (await issued.json()) as { access_token: string; refresh_token: string };
  }

  function refresh(refreshToken: string, clientId: string) {
    return postToken({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId });
  }

  it("retires a refresh token and the access token it belonged to once it is used", async () => {
    const prisma = await db();
    const userId = await seedUser();
    const clientId = await seedClient();
    const first = await issueTokens(userId, clientId);

    const refreshed = await refresh(first.refresh_token, clientId);
    expect(refreshed.status).toBe(200);
    const second = (await refreshed.json()) as { access_token: string; refresh_token: string };

    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(await prisma.oauthAccessToken.count({ where: { accessToken: first.access_token } })).toBe(0);
    expect(await prisma.oauthAccessToken.count({ where: { accessToken: second.access_token } })).toBe(1);
    expect((await refresh(second.refresh_token, clientId)).status).toBe(200);
  });

  it("revokes every token of the connection when a used refresh token comes back", async () => {
    const prisma = await db();
    const userId = await seedUser();
    const clientId = await seedClient();
    const otherClientId = await seedClient();
    const first = await issueTokens(userId, clientId);
    const unrelated = await issueTokens(userId, otherClientId);
    const refreshed = (await (await refresh(first.refresh_token, clientId)).json()) as { refresh_token: string };

    const replay = await refresh(first.refresh_token, clientId);

    expect(replay.status).toBe(401);
    expect(await replay.json()).toMatchObject({ error: "invalid_grant" });
    expect(await prisma.oauthAccessToken.count({ where: { userId, clientId } })).toBe(0);
    expect((await refresh(refreshed.refresh_token, clientId)).status).toBe(401);
    expect(await prisma.oauthAccessToken.count({ where: { accessToken: unrelated.access_token } })).toBe(1);
  });

  it("does not hand out tokens through the library session endpoint", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const tokens = await issueTokens(userId, clientId);
    const { auth } = await import("@/features/auth/better-auth");

    const response = await auth.handler(
      new Request("http://localhost:4000/api/auth/mcp/get-session", {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain(tokens.refresh_token);
  });

  it("binds every issued token to the workspace chosen at consent", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const consentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const service = await serviceSignedInAs(userId);

    const decision = await service.decideMcpConsent({
      consentCode,
      accept: true,
      companyId: workspaceId,
      accountWide: false,
    });
    const code = new URL(decision?.redirectURI ?? "").searchParams.get("code") ?? "";
    const issued = await exchange({ code, clientId, verifier });
    expect(issued.status).toBe(200);
    const tokens = await issued.json();

    const prisma = await db();
    const stored = await prisma.oauthAccessToken.findUnique({ where: { accessToken: tokens.access_token } });
    expect(stored?.companyId).toBe(workspaceId);

    const refreshed = await postToken({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    const refreshedTokens = await refreshed.json();
    const refreshedStored = await prisma.oauthAccessToken.findUnique({
      where: { accessToken: refreshedTokens.access_token },
    });
    expect(refreshedStored?.companyId).toBe(workspaceId);
    expect(refreshedStored?.accountWide).toBe(false);
  });

  it("refuses an approved code whose workspace binding is gone and keeps no token", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const consentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const service = await serviceSignedInAs(userId);

    const decision = await service.decideMcpConsent({
      consentCode,
      accept: true,
      companyId: workspaceId,
      accountWide: false,
    });
    const code = new URL(decision?.redirectURI ?? "").searchParams.get("code") ?? "";
    const prisma = await db();
    await prisma.authVerification.deleteMany({ where: { identifier: `mcp-code-workspace:${code}` } });

    const response = await exchange({ code, clientId, verifier });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
    expect(await prisma.oauthAccessToken.count({ where: { userId, clientId } })).toBe(0);
  });

  it("issues an account-wide token without a default workspace and keeps it across a refresh", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const verifier = randomUUID() + randomUUID();
    const consentCode = await seedAuthorizationCode({ userId, clientId, verifier, requireConsent: true });
    const service = await serviceSignedInAs(userId);

    const decision = await service.decideMcpConsent({ consentCode, accept: true, companyId: null, accountWide: true });
    const code = new URL(decision?.redirectURI ?? "").searchParams.get("code") ?? "";
    const response = await exchange({ code, clientId, verifier });
    const body = (await response.json()) as { access_token?: string; refresh_token?: string };
    const prisma = await db();

    expect(response.status).toBe(200);
    expect(
      (await prisma.oauthAccessToken.findUnique({ where: { accessToken: body.access_token ?? "" } }))?.companyId,
    ).toBeNull();

    const refreshed = await postToken({
      grant_type: "refresh_token",
      refresh_token: body.refresh_token ?? "",
      client_id: clientId,
    });
    const refreshedTokens = (await refreshed.json()) as { access_token?: string };
    expect(refreshed.status).toBe(200);
    expect(
      await prisma.oauthAccessToken.findUnique({
        where: { accessToken: refreshedTokens.access_token ?? "" },
        select: { companyId: true, accountWide: true },
      }),
    ).toEqual({ companyId: null, accountWide: true });
  });

  it("does not let another user see or decide a pending consent", async () => {
    const ownerId = await seedUser();
    const otherId = await seedUser();
    const clientId = await seedClient();
    const consentCode = await seedAuthorizationCode({
      userId: ownerId,
      clientId,
      verifier: randomUUID(),
      requireConsent: true,
    });
    const other = await serviceSignedInAs(otherId);
    const signedOut = await serviceSignedInAs(null);

    expect(await other.getMcpConsentPrompt({ consentCode, clientId })).toBeNull();
    expect(
      await other.decideMcpConsent({ consentCode, accept: true, companyId: workspaceId, accountWide: false }),
    ).toBeNull();
    expect(
      await signedOut.decideMcpConsent({ consentCode, accept: true, companyId: workspaceId, accountWide: false }),
    ).toBeNull();
    expect(await codeExists(consentCode)).toBe(true);

    const owner = await serviceSignedInAs(ownerId);
    expect(await owner.getMcpConsentPrompt({ consentCode, clientId: "another-client" })).toBeNull();
    expect(await owner.getMcpConsentPrompt({ consentCode, clientId })).toMatchObject({ clientName: "Consent client" });
  });

  it("removes an expired consent instead of deciding it", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const consentCode = await seedAuthorizationCode({
      userId,
      clientId,
      verifier: randomUUID(),
      requireConsent: true,
      expiresInMs: -1000,
    });
    const service = await serviceSignedInAs(userId);

    expect(
      await service.decideMcpConsent({ consentCode, accept: true, companyId: workspaceId, accountWide: false }),
    ).toBeNull();
    expect(await codeExists(consentCode)).toBe(false);
  });

  it("returns access_denied with the original state and forgets the code on denial", async () => {
    const userId = await seedUser();
    const clientId = await seedClient();
    const consentCode = await seedAuthorizationCode({
      userId,
      clientId,
      verifier: randomUUID(),
      requireConsent: true,
    });
    const service = await serviceSignedInAs(userId);

    const decision = await service.decideMcpConsent({
      consentCode,
      accept: false,
      companyId: workspaceId,
      accountWide: false,
    });
    const callback = new URL(decision?.redirectURI ?? "");

    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("state")).toBe("state-123");
    expect(callback.searchParams.has("code")).toBe(false);
    expect(await codeExists(consentCode)).toBe(false);
  });

  it("refuses to authorize toward a redirect URI registered before the rules, instead of redirecting there", async () => {
    const clientId = await seedClient("/dashboard");
    const { auth } = await import("@/features/auth/better-auth");
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: "/dashboard",
      response_type: "code",
      code_challenge: "a".repeat(43),
      code_challenge_method: "S256",
      state: "s",
    });

    const response = await auth.handler(
      new Request(`http://localhost:4000/api/auth/mcp/authorize?${query.toString()}`),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
  });

  it("registers a client whose redirect URIs are https, loopback http or the app's own scheme", async () => {
    const redirectUris = [
      "https://client.example.test/callback",
      "http://127.0.0.1:1455/auth/callback",
      "http://localhost:54545/callback",
      "http://[::1]:8080/callback",
      "cursor://anysphere.cursor-mcp/oauth/callback",
    ];

    const { status, json } = await registerClient({ client_name: "Accepted client", redirect_uris: redirectUris });

    expect(status).toBe(201);
    const prisma = await db();
    const stored = await prisma.oauthApplication.findUnique({ where: { clientId: String(json.client_id) } });
    expect(stored?.redirectUrls).toBe(redirectUris.join(","));
  });

  it.each([
    ["a relative path", ["/dashboard"]],
    ["text that is not a URI", ["not a uri"]],
    ["a file URL", ["file:///etc/passwd"]],
    ["a blob URL", ["blob:http://localhost:4000/x"]],
    ["plain http to a non-loopback host", ["http://evil.example.test/cb"]],
    ["user credentials before the host", ["https://localhost:4000@evil.example.test/cb"]],
    ["a fragment", ["https://client.example.test/cb#fragment"]],
    ["a redirect URI of 20,000 characters", [`https://client.example.test/${"a".repeat(20_000)}`]],
    ["eleven redirect URIs", Array.from({ length: 11 }, (_, i) => `https://client.example.test/cb/${i}`)],
  ])("refuses to register a client with %s and stores nothing", async (_label, redirectUris) => {
    const clientName = `Refused client ${randomUUID()}`;

    const { status, json } = await registerClient({ client_name: clientName, redirect_uris: redirectUris });

    expect(status).toBe(400);
    expect(json).toMatchObject({ error: "invalid_redirect_uri", error_description: expect.any(String) });
    expect(json.client_id).toBeUndefined();
    const prisma = await db();
    expect(await prisma.oauthApplication.count({ where: { name: clientName } })).toBe(0);
  });

  it.each(["client_name", "logo_uri", "metadata"])(
    "refuses to register a client whose %s fills more than 16 KB and stores nothing",
    async (field) => {
      const marker = randomUUID();
      const long = `https://client.example.test/${marker}/${"a".repeat(16 * 1024)}`;
      const oversized = field === "metadata" ? { note: long } : long;

      const { status, json } = await registerClient({
        client_name: marker,
        redirect_uris: [REDIRECT_URI],
        [field]: oversized,
      });

      expect(status).toBe(400);
      expect(json).toEqual({ error: "invalid_client_metadata", error_description: expect.any(String) });
      const prisma = await db();
      expect(await prisma.oauthApplication.count({ where: { name: { contains: marker } } })).toBe(0);
    },
  );

  it("refuses the registration that exceeds the hourly limit of an address and stores nothing", async () => {
    const { MCP_CLIENT_REGISTRATIONS_PER_HOUR, admitMcpClientRegistration } = await import(
      "@/features/auth/mcp-client-registration-limit"
    );
    const { CLIENT_ADDRESS_HEADER } = await import("@/core/network/client-address");
    const { auth } = await import("@/features/auth/better-auth");
    const headers = new Headers({ "content-type": "application/json", [CLIENT_ADDRESS_HEADER]: "203.0.113.50" });
    for (let sent = 0; sent < MCP_CLIENT_REGISTRATIONS_PER_HOUR; sent += 1) admitMcpClientRegistration(headers);
    const clientName = `Limited client ${randomUUID()}`;
    const body = { client_name: clientName, redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" };

    const response = await auth.handler(
      new Request("http://localhost:4000/api/auth/mcp/register", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );

    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    const prisma = await db();
    expect(await prisma.oauthApplication.count({ where: { name: clientName } })).toBe(0);
    expect((await registerClient({ client_name: "Other address", redirect_uris: [REDIRECT_URI] })).status).toBe(201);
  });

  it.each([true, false])(
    "refuses the consent decision of a client registered with an unusable redirect URI and forgets it (accept: %s)",
    async (accept) => {
      const userId = await seedUser();
      const clientId = await seedClient("/dashboard");
      const consentCode = await seedAuthorizationCode({
        userId,
        clientId,
        verifier: randomUUID(),
        requireConsent: true,
        redirectURI: "/dashboard",
      });
      const service = await serviceSignedInAs(userId);
      const { failureUnwindCause } = await import("@/core/validation/failure-unwind");

      const decision = service.decideMcpConsent({ consentCode, accept, companyId: null, accountWide: true });
      const error = await decision.then(
        () => null,
        (reason: unknown) => reason,
      );

      expect(failureUnwindCause(error)).toMatchObject({ code: "mcpRedirectUriUnusable", failureKind: "validation" });
      expect(await codeExists(consentCode)).toBe(false);
      const prisma = await db();
      expect(await prisma.oauthConsent.count({ where: { userId, clientId } })).toBe(0);
    },
  );

  it("does not expose the library consent endpoint that skips account-state checks", async () => {
    const { auth } = await import("@/features/auth/better-auth");

    const response = await auth.handler(
      new Request("http://localhost:4000/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: true, consent_code: randomUUID() }),
      }),
    );

    expect(response.status).toBe(404);
  });
});
