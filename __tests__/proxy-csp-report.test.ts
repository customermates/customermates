import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";

const getSession = vi.hoisted(() => vi.fn());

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
vi.mock("@/features/auth/better-auth", () => ({ auth: { api: { getSession } } }));

import proxy, { config } from "@/proxy";
import { IMAGE_SOURCE_REPORT_PATH } from "@/core/config/image-source-report";

describe("CSP report endpoint behind the proxy", () => {
  it("passes a report from a signed-out browser straight to the route, like the other public machine endpoints", async () => {
    expect(
      unstable_doesMiddlewareMatch({
        config: config as Parameters<typeof unstable_doesMiddlewareMatch>[0]["config"],
        url: IMAGE_SOURCE_REPORT_PATH,
      }),
    ).toBe(true);

    const response = await proxy(
      new NextRequest(`http://localhost:4000${IMAGE_SOURCE_REPORT_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/csp-report", cookie: "app.session_token=expired" },
        body: "{}",
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("location")).toBeNull();
    expect(getSession).not.toHaveBeenCalled();
  });
});
