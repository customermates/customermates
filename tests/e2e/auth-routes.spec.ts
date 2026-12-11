import type { APIRequestContext } from "@playwright/test";

import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";

import {
  PASSWORD_RESET_RATE_LIMITED_CODE,
  PASSWORD_RESET_REQUESTS_PER_HOUR,
  SIGN_IN_FAILED_CODE,
  SIGN_IN_FAILURES_PER_WINDOW,
  SIGN_IN_RATE_LIMITED_CODE,
  passwordResetRequestedIdentifier,
  signInFailureIdentifier,
} from "../../features/auth/sign-in-attempt-limit";
import { expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { clickHydrated, e2eAppMode } from "./workspace-switching";

// These checks talk HTTP to the server Playwright starts, which is `next start` on a production build. A Vitest test
// hands the auth handler Node's own Request class; the built server hands it a different one. A request copy that
// worked in every unit test once answered 500 on every /api/auth route of the built server. Each assertion names its
// route so a failure points at the route that broke.

test.skip(e2eAppMode() === "demo", "Demo mode signs every visitor in as the shared demo account");

const REDIRECT_URI = "https://connector.example.test/callback";

// Behind one proxy hop the last forwarded address is the visitor. A fresh address per call keeps these requests out of
// the per-address limits the other tests of this server share.
function forwardedFor() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

function strongPassword() {
  return `${randomBytes(12).toString("hex")}Aa1!`;
}

async function seedPassword(database: import("pg").Client, authUserId: string) {
  const password = strongPassword();
  await database.query(
    'INSERT INTO "AuthAccount" (id,"accountId","providerId","userId",password,"updatedAt") VALUES ($1,$2,\'credential\',$2,$3,NOW())',
    [randomUUID(), authUserId, await hashPassword(password)],
  );
  const login = await database.query<{ email: string }>('SELECT email FROM "AuthUser" WHERE id=$1', [authUserId]);
  return { email: login.rows[0].email, password };
}

function authPost(request: APIRequestContext, path: string, data: unknown) {
  const { baseUrl } = localE2eEnvironment();
  return request.post(`${baseUrl}/api/auth${path}`, {
    headers: { origin: baseUrl, "x-forwarded-for": forwardedFor() },
    data,
  });
}

async function mcpInitialize(accessToken: string) {
  const response = await fetch(`${localE2eEnvironment().baseUrl}/api/v1/mcp`, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "auth-routes", version: "1" } },
    }),
  });
  await response.body?.cancel();
  return response.status;
}

const TokensSchema = z.object({ access_token: z.string(), refresh_token: z.string() });

test("sign-in, the session read and the password reset answer on the built server", async ({
  request,
  database,
  workspace,
}) => {
  const { baseUrl } = localE2eEnvironment();
  const { email, password } = await seedPassword(database, workspace.authUserId);

  const health = await request.get(`${baseUrl}/api/auth/ok`);
  expect(health.status(), "GET /api/auth/ok").toBe(200);

  const wrong = await authPost(request, "/sign-in/email", { email, password: "not-the-password" });
  expect(wrong.status(), "POST /api/auth/sign-in/email with a wrong password").toBe(401);
  expect(await wrong.json()).toMatchObject({ code: SIGN_IN_FAILED_CODE });

  const signedIn = await authPost(request, "/sign-in/email", { email, password });
  expect(signedIn.status(), `POST /api/auth/sign-in/email: ${await signedIn.text()}`).toBe(200);

  const session = await request.get(`${baseUrl}/api/auth/get-session`);
  expect(session.status(), "GET /api/auth/get-session").toBe(200);
  expect(await session.json()).toMatchObject({ user: { email } });

  const requested = await authPost(request, "/request-password-reset", { email, redirectTo: "/auth/reset-password" });
  expect(requested.status(), `POST /api/auth/request-password-reset: ${await requested.text()}`).toBe(200);
  const resetToken = async () =>
    (
      await database.query<{ identifier: string }>(
        'SELECT identifier FROM "AuthVerification" WHERE value=$1 AND identifier LIKE \'reset-password:%\'',
        [workspace.authUserId],
      )
    ).rows[0]?.identifier.slice("reset-password:".length) ?? null;
  await expect.poll(resetToken, { message: "the reset request stores a reset token" }).not.toBeNull();

  const newPassword = strongPassword();
  const reset = await authPost(request, "/reset-password", { newPassword, token: await resetToken() });
  expect(reset.status(), `POST /api/auth/reset-password: ${await reset.text()}`).toBe(200);

  const oldPassword = await authPost(request, "/sign-in/email", { email, password });
  expect(oldPassword.status(), "POST /api/auth/sign-in/email with the replaced password").toBe(401);
  const withNewPassword = await authPost(request, "/sign-in/email", { email, password: newPassword });
  expect(withNewPassword.status(), "POST /api/auth/sign-in/email with the new password").toBe(200);

  await database.query('DELETE FROM "AuthVerification" WHERE identifier = ANY($1)', [
    [signInFailureIdentifier(email), passwordResetRequestedIdentifier(email)],
  ]);
});

test("failed sign-ins for one account end in 429 although every request names another address", async ({
  request,
  database,
  workspace,
}) => {
  const { email, password } = await seedPassword(database, workspace.authUserId);
  try {
    for (let attempt = 1; attempt <= SIGN_IN_FAILURES_PER_WINDOW; attempt += 1) {
      const response = await authPost(request, "/sign-in/email", { email, password: `wrong-${attempt}` });
      expect(response.status(), `wrong password ${attempt} on POST /api/auth/sign-in/email`).toBe(401);
    }
    const locked = await authPost(request, "/sign-in/email", { email, password });
    expect(locked.status(), "the right password after the limit on POST /api/auth/sign-in/email").toBe(429);
    expect(await locked.json()).toMatchObject({ code: SIGN_IN_RATE_LIMITED_CODE });
  } finally {
    await database.query('DELETE FROM "AuthVerification" WHERE identifier=$1', [signInFailureIdentifier(email)]);
  }
});

test("password reset requests for one email end in 429 although every request names another address", async ({
  request,
  database,
}) => {
  const email = `auth-routes-${randomUUID()}@example.test`;
  try {
    for (let attempt = 1; attempt <= PASSWORD_RESET_REQUESTS_PER_HOUR; attempt += 1) {
      const response = await authPost(request, "/request-password-reset", { email, redirectTo: "/auth/reset-password" });
      expect(response.status(), `request ${attempt} on POST /api/auth/request-password-reset`).toBe(200);
    }
    const limited = await authPost(request, "/request-password-reset", { email, redirectTo: "/auth/reset-password" });
    expect(limited.status(), "the request after the limit on POST /api/auth/request-password-reset").toBe(429);
    expect(await limited.json()).toMatchObject({ code: PASSWORD_RESET_RATE_LIMITED_CODE });
  } finally {
    await database.query('DELETE FROM "AuthVerification" WHERE identifier=$1', [passwordResetRequestedIdentifier(email)]);
  }
});

test("the MCP OAuth register, authorize and token routes answer on the built server", async ({
  page,
  request,
  database,
}) => {
  const { baseUrl } = localE2eEnvironment();
  await page.route(`${REDIRECT_URI}**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Connector callback</title>" }),
  );

  const discovery = await request.get(`${baseUrl}/.well-known/oauth-authorization-server`);
  expect(discovery.status(), "GET /.well-known/oauth-authorization-server").toBe(200);
  const endpoints = z
    .object({ registration_endpoint: z.string(), authorization_endpoint: z.string(), token_endpoint: z.string() })
    .parse(await discovery.json());

  const registered = await request.post(endpoints.registration_endpoint, {
    headers: { "x-forwarded-for": forwardedFor() },
    data: {
      client_name: "Production auth check",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
  });
  expect(registered.status(), `POST ${endpoints.registration_endpoint}: ${await registered.text()}`).toBe(201);
  const { client_id: clientId } = z.object({ client_id: z.string() }).parse(await registered.json());

  try {
    const verifier = randomBytes(32).toString("base64url");
    const authorizeUrl = `${endpoints.authorization_endpoint}?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      scope: "openid offline_access",
      state: "production-check",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${baseUrl}/api/v1/mcp`,
    })}`;

    const anonymous = await request.get(authorizeUrl, { maxRedirects: 0 });
    expect(anonymous.status(), `GET ${endpoints.authorization_endpoint} without a session`).toBeLessThan(400);
    expect(anonymous.headers().location ?? "", "an anonymous authorize request is sent to sign in").toContain(
      "/auth/signin",
    );

    await page.goto(authorizeUrl);
    await expect(page).toHaveURL(/\/en\/auth\/mcp-consent\?/);
    await clickHydrated(page.getByRole("button", { name: "Approve", exact: true }));
    await expect(page).toHaveURL(/^https:\/\/connector\.example\.test\/callback\?/);
    const callback = new URL(page.url());
    expect(callback.searchParams.get("state")).toBe("production-check");
    const code = callback.searchParams.get("code") ?? "";
    expect(code, "the consent returns an authorization code").toBeTruthy();

    const exchanged = await request.post(endpoints.token_endpoint, {
      form: {
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      },
    });
    expect(exchanged.status(), `POST ${endpoints.token_endpoint} (authorization code): ${await exchanged.text()}`).toBe(
      200,
    );
    const first = TokensSchema.parse(await exchanged.json());
    expect(await mcpInitialize(first.access_token), "POST /api/v1/mcp with the issued access token").toBe(200);

    const refresh = (refreshToken: string) =>
      request.post(endpoints.token_endpoint, {
        form: { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId },
      });
    const refreshed = await refresh(first.refresh_token);
    expect(refreshed.status(), `POST ${endpoints.token_endpoint} (refresh): ${await refreshed.text()}`).toBe(200);
    const second = TokensSchema.parse(await refreshed.json());
    expect(second.refresh_token, "a refresh issues a new refresh token").not.toBe(first.refresh_token);
    expect(await mcpInitialize(second.access_token), "POST /api/v1/mcp with the refreshed access token").toBe(200);

    const replayed = await refresh(first.refresh_token);
    expect(replayed.status(), `POST ${endpoints.token_endpoint} replaying a used refresh token`).toBe(401);
    expect(await replayed.json()).toMatchObject({ error: "invalid_grant" });
    expect(await mcpInitialize(second.access_token), "a replay revokes every token of the connection").toBe(401);

    const hiddenSession = await request.get(`${baseUrl}/api/auth/mcp/get-session`, {
      headers: { authorization: `Bearer ${second.access_token}` },
    });
    expect(hiddenSession.status(), "GET /api/auth/mcp/get-session stays closed").toBe(404);
  } finally {
    await database.query('DELETE FROM "OauthAccessToken" WHERE "clientId"=$1', [clientId]);
    await database.query('DELETE FROM "OauthConsent" WHERE "clientId"=$1', [clientId]);
    await database.query('DELETE FROM "OauthApplication" WHERE "clientId"=$1', [clientId]);
    await database.query("DELETE FROM \"AuthVerification\" WHERE identifier LIKE 'mcp-refresh-used:%' AND value LIKE $1", [
      `%"clientId":"${clientId}"%`,
    ]);
  }
});
