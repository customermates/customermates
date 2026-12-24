import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ capture: vi.fn(), install: vi.fn() }));
vi.mock("../process-errors", () => ({ installProcessErrorHandlers: state.install }));
vi.mock("../server", () => ({ captureException: state.capture }));

import { runWithErrorContext } from "../error-context";
import { registerProcessErrors, reportRequestError } from "../register-server-reporting";

const REQUEST = { path: "/en/account", method: "GET", headers: { cookie: "a=1", accept: ["text/html", "*/*"] } };

async function failureOf(user?: { id: string }): Promise<Error> {
  const failure = new Error("failed");
  await runWithErrorContext({ user, tags: { area: "account" } }, () => Promise.reject(failure)).catch(() => undefined);
  return failure;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercel");
});
afterEach(() => vi.unstubAllEnvs());

describe("errors of the server process", () => {
  it("are reported on Vercel, which ends a broken process itself", () => {
    vi.stubEnv("VERCEL", "1");
    registerProcessErrors();
    expect(state.install).toHaveBeenCalledWith(expect.anything(), false);
  });

  it("are reported and end a process that stands alone", () => {
    vi.stubEnv("VERCEL", "");
    registerProcessErrors();
    expect(state.install).toHaveBeenCalledWith(expect.anything(), true);
  });

  it("are left to Node when reporting is off", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off");
    registerProcessErrors();
    expect(state.install).not.toHaveBeenCalled();
  });
});

describe("an error of a request", () => {
  it("is reported with its path and what was known where it was thrown", async () => {
    const failure = await failureOf();
    await reportRequestError(failure, REQUEST);
    expect(state.capture).toHaveBeenCalledWith(failure, { tags: { area: "account" }, path: "/en/account" });
  });

  it("gets the user from the request when nobody was known where it was thrown", async () => {
    const failure = await failureOf();
    const resolveContext = vi.fn((_headers: Headers, _path: string) => Promise.resolve({ user: { id: "reader" } }));

    await reportRequestError(failure, REQUEST, resolveContext);

    expect(state.capture).toHaveBeenCalledWith(failure, { user: { id: "reader" }, path: "/en/account" });
    const [headers, path] = resolveContext.mock.calls[0];
    expect(path).toBe("/en/account");
    expect(Object.fromEntries(headers)).toEqual({ accept: "text/html, */*", cookie: "a=1" });
  });

  it("keeps the user who was known where it was thrown", async () => {
    const failure = await failureOf({ id: "owner" });
    const resolveContext = vi.fn();

    await reportRequestError(failure, REQUEST, resolveContext);

    expect(resolveContext).not.toHaveBeenCalled();
    expect(state.capture).toHaveBeenCalledWith(failure, {
      user: { id: "owner" },
      tags: { area: "account" },
      path: "/en/account",
    });
  });

  it("is not reported when the address for reports itself failed", async () => {
    await reportRequestError(new Error("failed"), { ...REQUEST, path: "/api/observability/errors" });
    expect(state.capture).not.toHaveBeenCalled();
  });

  it("is not reported when reporting is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off");
    await reportRequestError(new Error("failed"), REQUEST);
    expect(state.capture).not.toHaveBeenCalled();
  });
});
