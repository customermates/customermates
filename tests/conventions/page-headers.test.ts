import type { NextConfig } from "next";

import "next/dist/server/node-environment-baseline";
import { PHASE_PRODUCTION_SERVER } from "next/constants";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { PAGE_HEADERS } from "@/core/config/page-headers";

let headers: NextConfig["headers"];

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off");
  const { default: configure } = await import("@/next.config");
  ({ headers } = await configure(PHASE_PRODUCTION_SERVER, { defaultConfig: {} }));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function answered(path: string): Promise<Headers> {
  const response = await unstable_getResponseFromNextConfig({
    nextConfig: { headers },
    url: `https://app.example${path}`,
  });
  return response.headers;
}

describe("headers of every page", () => {
  it.each(["/", "/en", "/de/pricing", "/en/docs/app-records", "/en/auth/signin", "/en/w/acme/inbox"])(
    "come with %s",
    async (path) => {
      const found = await answered(path);

      for (const { key, value } of PAGE_HEADERS) expect(found.get(key), key).toBe(value);
      expect(found.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    },
  );

  it("keep the address of a form out of the pages it links to", async () => {
    const found = await answered("/en/f/token");

    expect(found.get("Referrer-Policy")).toBe("no-referrer");
    expect(found.get("Permissions-Policy")).toBe(PAGE_HEADERS[2].value);
  });

  it.each(["/api/v1/users/me", "/api/notifications/unsubscribe", "/api/calendar/subscriptions/token"])(
    "leave %s the referrer policy it sets itself",
    async (path) => {
      const found = await answered(path);

      expect(found.get("Referrer-Policy")).toBeNull();
      expect(found.get("Permissions-Policy")).toBeNull();
      expect(found.get("X-Content-Type-Options")).toBe("nosniff");
    },
  );

  it("let a dictation extension use the microphone on our own pages, but no page embedded in them", () => {
    expect(PAGE_HEADERS[2].value).toContain("microphone=(self)");
  });
});
