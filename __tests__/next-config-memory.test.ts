import type { NextConfig } from "next";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { APP_MODE: "self-hosted", AUTH_ALLOWED_HOSTS: ["crm.example.com"], BASE_URL: "https://crm.example.com" },
}));

vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("workflow/next", () => ({ withWorkflow: (config: NextConfig) => () => config }));
vi.mock("fumadocs-mdx/next", () => ({ createMDX: () => (config: NextConfig) => config }));
vi.mock("next-intl/plugin", () => ({ default: () => (config: NextConfig) => config }));

async function loadsPagesAtTheStart(appMode: string) {
  mocks.env.APP_MODE = appMode;
  vi.resetModules();
  const { default: configure } = await import("@/next.config");
  const config = await configure("phase-test", { defaultConfig: {} });

  return config.experimental?.preloadEntriesOnStart;
}

beforeAll(() => vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off"));
afterAll(() => vi.unstubAllEnvs());

describe("page modules at the start of the server", () => {
  it("are loaded on demand on a self-hosted instance, so it also starts on a small machine", async () => {
    expect(await loadsPagesAtTheStart("self-hosted")).toBe(false);
  });

  it("are loaded ahead everywhere else", async () => {
    expect(await loadsPagesAtTheStart("cloud")).toBe(true);
  });
});
