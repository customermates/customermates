import { afterEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as "cloud" | "demo" | "self-hosted",
  BASE_URL: "https://customermates.com",
}));
const requestHost = vi.hoisted(() => ({ value: "customermates.com" }));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: requestHost.value })),
}));

import robots from "../robots";

describe("robots.txt", () => {
  afterEach(() => {
    mockEnv.APP_MODE = "cloud";
    requestHost.value = "customermates.com";
  });

  it("disallows every path and names no sitemap on a self-hosted instance", async () => {
    mockEnv.APP_MODE = "self-hosted";
    mockEnv.BASE_URL = "https://crm.example.com";
    requestHost.value = "crm.example.com";

    await expect(robots()).resolves.toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
    mockEnv.BASE_URL = "https://customermates.com";
  });

  it.each(["cloud", "demo"] as const)(
    "allows every page, keeps crawlers off the router's prefetch payloads and names the sitemap on %s",
    async (mode) => {
      mockEnv.APP_MODE = mode;

      await expect(robots()).resolves.toEqual({
        rules: [{ userAgent: "*", allow: "/", disallow: ["/*?_rsc=", "/*&_rsc="] }],
        sitemap: "https://customermates.com/sitemap.xml",
      });
    },
  );
});
