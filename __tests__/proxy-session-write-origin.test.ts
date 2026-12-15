import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-intl/middleware", () => ({ default: () => vi.fn() }));
vi.mock("@/i18n/routing", () => ({
  appRouting: {},
  contentRouting: {},
  isContentPage: vi.fn(() => false),
  isPublicPage: vi.fn(() => false),
}));
vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    AUTH_ALLOWED_HOSTS: ["crm.example.com", "*.crm.example.com"],
    BASE_URL: "https://crm.example.com",
  },
}));
vi.mock("@/features/auth/better-auth", () => ({ auth: { api: { getSession: vi.fn() } } }));

import proxy from "@/proxy";
import {
  CROSS_ORIGIN_SESSION_WRITE_MESSAGE,
  SESSION_WRITE_CONTENT_TYPE_MESSAGE,
} from "@/core/api/session-write-origin";

const SESSION = { cookie: "app.session_token=session" };

function send(path: string, method: string, headers: Record<string, string>) {
  return proxy(
    new NextRequest(`https://crm.example.com${path}`, {
      method,
      headers,
      ...(method === "GET" ? {} : { body: "{}" }),
    }),
  );
}

const passed = (response: Response) =>
  response.headers.get("x-middleware-next") === "1" || response.headers.has("x-middleware-rewrite");

describe("writes authenticated by the session cookie", () => {
  it.each(["/api/v1/roles/save", "/api/w/acme/v1/roles/save", "/api/agent/messages", "/api/w/acme/agent/messages"])(
    "refuses a text/plain POST to %s, the only cross-site write a browser sends without asking first",
    async (path) => {
      const response = await send(path, "POST", { ...SESSION, "content-type": "text/plain" });

      expect(response.status).toBe(415);
      expect(await response.json()).toBe(SESSION_WRITE_CONTENT_TYPE_MESSAGE);
    },
  );

  it.each(["https://other.test", "https://auth.crm.example.com", "http://crm.example.com"])(
    "refuses a write that names the foreign origin %s",
    async (origin) => {
      const response = await send("/api/v1/roles/save", "POST", {
        ...SESSION,
        origin,
        "content-type": "application/json",
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toBe(CROSS_ORIGIN_SESSION_WRITE_MESSAGE);
    },
  );

  it("refuses a foreign origin on the other write methods as well", async () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const response = await send("/api/v1/files/1", method, { ...SESSION, origin: "https://other.test" });
      expect(response.status).toBe(403);
    }
  });

  it("passes the application's own JSON write, with or without an Origin header", async () => {
    const own = { ...SESSION, "content-type": "application/json; charset=utf-8" };

    expect(passed(await send("/api/v1/roles/save", "POST", { ...own, origin: "https://crm.example.com" }))).toBe(true);
    expect(passed(await send("/api/w/acme/v1/roles/save", "POST", own))).toBe(true);
    expect(passed(await send("/api/v1/files/1", "PATCH", own))).toBe(true);
  });

  it.each<Record<string, string>>([{ "x-api-key": "key" }, { authorization: "Bearer token" }, {}])(
    "leaves a request that carries %o instead of only the cookie untouched",
    async (credential) => {
      const response = await send("/api/v1/roles/save", "POST", {
        ...credential,
        origin: "https://other.test",
        "content-type": "text/plain",
      });

      expect(passed(response)).toBe(true);
    },
  );

  it("leaves a client that sends both a cookie and an API key to the API key rules", async () => {
    const response = await send("/api/v1/roles/save", "POST", {
      ...SESSION,
      "x-api-key": "key",
      "content-type": "text/plain",
    });

    expect(passed(response)).toBe(true);
  });

  it("does not touch reads or routes outside the REST and assistant API", async () => {
    expect(passed(await send("/api/v1/roles", "GET", { ...SESSION, origin: "https://other.test" }))).toBe(true);
    expect(
      passed(
        await send("/api/notifications/unsubscribe", "POST", {
          ...SESSION,
          "content-type": "application/x-www-form-urlencoded",
        }),
      ),
    ).toBe(true);
  });
});
