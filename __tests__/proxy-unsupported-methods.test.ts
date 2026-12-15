import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/middleware", () => ({ default: () => vi.fn() }));
vi.mock("@/i18n/routing", () => ({
  appRouting: {},
  contentRouting: {},
  isContentPage: vi.fn(() => false),
  isPublicPage: vi.fn(() => false),
}));
vi.mock("@/env", () => ({
  env: { APP_MODE: "cloud", AUTH_ALLOWED_HOSTS: ["localhost:4000"], BASE_URL: "http://localhost:4000" },
}));
vi.mock("@/features/auth/better-auth", () => ({ auth: { api: { getSession: vi.fn() } } }));

import proxy from "@/proxy";

function requestWithMethod(method: string, path: string): NextRequest {
  const url = new URL(`http://localhost:4000${path}`);
  return { method, url: url.toString(), nextUrl: url, headers: new Headers() } as unknown as NextRequest;
}

describe("request methods the app does not serve", () => {
  it.each([
    ["TRACE", "/api/v1/records/query"],
    ["TRACE", "/api/does-not-exist"],
    ["TRACE", "/en/pricing"],
    ["CONNECT", "/api/v1/records/query"],
    ["PROPFIND", "/en"],
  ])("answers %s %s with 405 and the methods it serves", async (method, path) => {
    const response = await proxy(requestWithMethod(method, path));

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
  });
});
