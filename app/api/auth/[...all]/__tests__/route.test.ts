import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { APP_MODE: "demo" as "cloud" | "demo" | "self-hosted" },
  handler: vi.fn<(request: Request) => Promise<Response>>(),
}));

vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("@/features/auth/better-auth", () => ({ auth: { handler: mocks.handler } }));
vi.mock("@/core/network/client-address", () => ({
  withClientAddress: (request: Request) => Promise.resolve(request),
}));

import { GET, POST } from "@/app/api/auth/[...all]/route";
import { DEMO_MODE_MESSAGE } from "@/core/errors/app-errors";

const OPEN = ["error", "get-session", "mcp/authorize", "mcp/register", "mcp/token"];
const CLOSED = [
  "callback/google",
  "change-email",
  "change-password",
  "delete-user",
  "list-sessions",
  "request-password-reset",
  "revoke-other-sessions",
  "revoke-sessions",
  "sign-in/email",
  "sign-out",
  "sign-up/email",
  "update-user",
  "verify-password",
  "an-address-the-library-adds-later",
  "mcp/register/more",
  "get-session/",
];

function call(path: string, method: "GET" | "POST"): Promise<Response> {
  const request = new Request(`https://demo.example.test/api/auth/${path}`, {
    method,
    ...(method === "POST" ? { body: "{}", headers: { "content-type": "application/json" } } : {}),
  });
  return method === "GET" ? GET(request) : POST(request);
}

describe("sign-in library behind /api/auth", () => {
  beforeEach(() => {
    mocks.env.APP_MODE = "demo";
    mocks.handler.mockReset();
    mocks.handler.mockImplementation(() => Promise.resolve(new Response(null, { status: 200 })));
  });

  it.each(CLOSED)("answers 403 for %s in the demo and never asks the library", async (path) => {
    for (const method of ["GET", "POST"] as const) {
      const response = await call(path, method);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ message: DEMO_MODE_MESSAGE });
    }
    expect(mocks.handler).not.toHaveBeenCalled();
  });

  it.each(OPEN)("keeps %s open in the demo", async (path) => {
    expect((await call(path, "GET")).status).toBe(200);
    expect(mocks.handler).toHaveBeenCalledOnce();
  });

  it.each(["cloud", "self-hosted"] as const)("passes every address on in %s", async (mode) => {
    mocks.env.APP_MODE = mode;

    for (const path of [...OPEN, ...CLOSED]) expect((await call(path, "POST")).status).toBe(200);
    expect(mocks.handler).toHaveBeenCalledTimes(OPEN.length + CLOSED.length);
  });
});
