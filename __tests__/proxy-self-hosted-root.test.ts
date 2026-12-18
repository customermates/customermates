import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest as NextRequestValue, NextResponse } from "next/server";

import { APP_LOCALES } from "@/i18n/locale-registry";

type SessionResult = {
  session: { expiresAt: Date };
  user: { email: string };
};

const mocks = vi.hoisted(() => ({
  getSession: vi.fn<(input: unknown) => Promise<SessionResult | null>>(),
  intlMiddleware: vi.fn<(request: NextRequest) => NextResponse>(),
  isPublicPage: vi.fn<(request: NextRequest) => boolean>(),
  isContentPage: vi.fn<(request: NextRequest) => boolean>(),
  isProtectedPage: vi.fn<(request: NextRequest) => boolean>(),
}));
const mockEnv = vi.hoisted(() => ({
  APP_MODE: "self-hosted" as "cloud" | "demo" | "self-hosted",
  AUTH_ALLOWED_HOSTS: ["localhost:4000"],
  BASE_URL: "http://localhost:4000",
}));

vi.mock("next-intl/middleware", () => ({
  default: () => mocks.intlMiddleware,
}));

vi.mock("@/i18n/routing", () => ({
  appRouting: {},
  isPublicPage: mocks.isPublicPage,
  isContentPage: mocks.isContentPage,
  isProtectedPage: mocks.isProtectedPage,
  contentRouting: {},
}));

vi.mock("@/env", () => ({
  env: mockEnv,
}));

vi.mock("@/features/auth/better-auth", () => ({
  auth: {
    api: {
      getSession: mocks.getSession,
      signInEmail: vi.fn(),
      signOut: vi.fn(),
    },
  },
}));

import proxy from "@/proxy";

const MEMBER_SESSION: SessionResult = {
  session: { expiresAt: new Date(Date.now() + 60 * 60_000) },
  user: { email: "member@example.com" },
};

function request(pathname: string, cookie?: string): NextRequest {
  return new NextRequestValue(`http://localhost:4000${pathname}`, {
    headers: cookie ? { cookie } : undefined,
  });
}

describe("root of a self-hosted instance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.APP_MODE = "self-hosted";
    mocks.intlMiddleware.mockImplementation(() => NextResponse.next());
    mocks.isPublicPage.mockReturnValue(false);
    mocks.isContentPage.mockReturnValue(true);
    mocks.isProtectedPage.mockReturnValue(false);
  });

  it("keeps negotiating the locale for the bare root", async () => {
    mocks.intlMiddleware.mockImplementation(() => NextResponse.redirect("http://localhost:4000/de"));

    const response = await proxy(request("/"));

    expect(response.headers.get("location")).toBe("http://localhost:4000/de");
  });

  it.each(APP_LOCALES)("sends a signed-out visitor of /%s to the sign-in page in that locale", async (locale) => {
    const response = await proxy(request(`/${locale}`));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`http://localhost:4000/${locale}/auth/signin`);
    expect(mocks.intlMiddleware).not.toHaveBeenCalled();
  });

  it("keeps sending a signed-in member from the root to the workspace", async () => {
    mocks.getSession.mockResolvedValue(MEMBER_SESSION);

    const response = await proxy(request("/en", "app.session_token=member"));

    expect(response.headers.get("location")).toBe("http://localhost:4000/en/dashboard");
  });

  it("still serves the website and documentation pages at their own paths", async () => {
    const response = await proxy(request("/en/terms"));

    expect(response.headers.get("location")).toBeNull();
    expect(mocks.intlMiddleware).toHaveBeenCalledOnce();
  });

  it("serves the home page at the root on Cloud", async () => {
    mockEnv.APP_MODE = "cloud";

    const response = await proxy(request("/en"));

    expect(response.headers.get("location")).toBeNull();
    expect(mocks.intlMiddleware).toHaveBeenCalledOnce();
  });

  it("marks every page response of a self-hosted instance noindex, nofollow and leaves Cloud alone", async () => {
    const selfHosted = await proxy(request("/en/terms"));
    expect(selfHosted.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    mockEnv.APP_MODE = "cloud";
    const cloud = await proxy(request("/en/terms"));
    expect(cloud.headers.get("x-robots-tag")).toBeNull();
  });
});
