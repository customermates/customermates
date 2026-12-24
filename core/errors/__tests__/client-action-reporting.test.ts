import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/core/observability/browser", () => ({
  captureException,
}));

import { registerApplicationErrorHandler, reportApplicationError, runUserAction } from "../report-application-error";

let unregister = () => {};

beforeEach(() => {
  captureException.mockClear();
  vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercel");
});

afterEach(() => {
  unregister();
  unregister = () => {};
  vi.unstubAllEnvs();
});

describe("client action reporting", () => {
  it("shows a transport interruption to the application handler without sending it to Sentry", () => {
    const seen: unknown[] = [];
    unregister = registerApplicationErrorHandler((error) => seen.push(error));
    const error = new TypeError("Failed to fetch");

    reportApplicationError(error);

    expect(seen).toEqual([error]);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("continues to capture a genuine application error", async () => {
    const seen: unknown[] = [];
    unregister = registerApplicationErrorHandler((error) => seen.push(error));
    const error = new TypeError("Cannot read properties of undefined");

    reportApplicationError(error);

    expect(seen).toEqual([error]);
    await vi.waitFor(() => expect(captureException).toHaveBeenCalledExactlyOnceWith(error));
  });

  it("runs immediately and contains both synchronous throws and asynchronous rejections", async () => {
    const seen: unknown[] = [];
    unregister = registerApplicationErrorHandler((error) => seen.push(error));
    const synchronous = new Error("sync");
    const asynchronous = new Error("async");

    let ranSynchronously = false;
    runUserAction(() => {
      ranSynchronously = true;
      throw synchronous;
    });
    runUserAction(() => Promise.reject(asynchronous));

    expect(ranSynchronously).toBe(true);
    await vi.waitFor(() => expect(seen).toEqual([synchronous, asynchronous]));
  });
});
