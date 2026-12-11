import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RANDOM_SECRET = "3f9c1e7a5b2d4860a1c3e5f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b";

const state = vi.hoisted(() => ({
  install: vi.fn(),
  env: {
    NODE_ENV: "production",
    APP_MODE: "self-hosted",
    BETTER_AUTH_SECRET: "",
    CRON_SECRET: undefined as string | undefined,
  },
}));
vi.mock("@/env", () => ({ env: state.env }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("@/core/observability/process-errors", () => ({ installProcessErrorHandlers: state.install }));

beforeEach(() => {
  state.install.mockClear();
  state.env.NODE_ENV = "production";
  state.env.APP_MODE = "self-hosted";
  state.env.BETTER_AUTH_SECRET = RANDOM_SECRET;
  state.env.CRON_SECRET = undefined;
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercel");
});
afterEach(() => vi.unstubAllEnvs());

describe("instrumentation process ownership", () => {
  it("reports process errors on Vercel but leaves the fatal exit to its shared runtime", async () => {
    vi.stubEnv("VERCEL", "1");
    await (await import("../instrumentation")).register();
    expect(state.install).toHaveBeenCalledWith(expect.anything(), false);
  });

  it("keeps fatal error reporting for the standalone Node process", async () => {
    vi.stubEnv("VERCEL", "");
    await (await import("../instrumentation")).register();
    expect(state.install).toHaveBeenCalledWith(expect.anything(), true);
  });
});

describe("instrumentation signing secret gate", () => {
  it.each(["change-this-to-a-long-random-secret", "", "short-secret"])(
    "refuses to start a production server with the signing secret %j",
    async (secret) => {
      state.env.BETTER_AUTH_SECRET = secret;

      await expect((await import("../instrumentation")).register()).rejects.toThrow(
        /Customermates does not start: BETTER_AUTH_SECRET/u,
      );
      expect(state.install).not.toHaveBeenCalled();
    },
  );

  it("refuses the published placeholder in cloud mode as well", async () => {
    state.env.APP_MODE = "cloud";
    state.env.BETTER_AUTH_SECRET = "XXX";

    await expect((await import("../instrumentation")).register()).rejects.toThrow(/published placeholder/u);
  });

  it("starts with a random secret", async () => {
    await expect((await import("../instrumentation")).register()).resolves.toBeUndefined();
  });

  it("does not judge the secret during the build or outside production", async () => {
    state.env.BETTER_AUTH_SECRET = "XXX";
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    await expect((await import("../instrumentation")).register()).resolves.toBeUndefined();

    vi.stubEnv("NEXT_PHASE", "");
    state.env.NODE_ENV = "development";
    await expect((await import("../instrumentation")).register()).resolves.toBeUndefined();
  });
});
