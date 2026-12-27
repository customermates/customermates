import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as "cloud" | "demo" | "self-hosted",
  VERCEL_ENV: "production" as "preview" | "production" | undefined,
}));
const afterResponse = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException }));
vi.mock("@/core/utils/after-response", () => ({
  runAfterResponse: (task: () => Promise<unknown>) => {
    afterResponse.push(task);
  },
}));

import { WelcomeEmailDispatcher } from "../welcome-email-dispatcher";

describe("WelcomeEmailDispatcher", () => {
  beforeEach(() => {
    Object.assign(mockEnv, { APP_MODE: "cloud", VERCEL_ENV: "production" });
    afterResponse.length = 0;
    captureException.mockReset();
  });

  it("sends the welcome of this one member only after the response", async () => {
    const invoke = vi.fn(() => Promise.resolve());

    new WelcomeEmailDispatcher({ invoke }).dispatch("user-1");
    expect(invoke).not.toHaveBeenCalled();

    await afterResponse[0]();
    expect(invoke).toHaveBeenCalledExactlyOnceWith({ userId: "user-1" });
  });

  it("reports a failure instead of passing it on", async () => {
    const failure = new Error("database gone");

    new WelcomeEmailDispatcher({ invoke: () => Promise.reject(failure) }).dispatch("user-1");
    await expect(afterResponse[0]()).resolves.toBeUndefined();

    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, { tags: { kind: "trial-welcome" } });
  });

  it.each([
    { APP_MODE: "self-hosted", VERCEL_ENV: undefined },
    { APP_MODE: "demo", VERCEL_ENV: "production" },
    { APP_MODE: "cloud", VERCEL_ENV: "preview" },
  ])("stays silent wherever the daily job sends no welcome: $APP_MODE, $VERCEL_ENV", (environment) => {
    Object.assign(mockEnv, environment);

    new WelcomeEmailDispatcher({ invoke: vi.fn() }).dispatch("user-1");

    expect(afterResponse).toEqual([]);
  });
});
