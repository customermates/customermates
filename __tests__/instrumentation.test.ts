import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RANDOM_SECRET = "3f9c1e7a5b2d4860a1c3e5f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b";

const state = vi.hoisted(() => ({
  capture: vi.fn(),
  install: vi.fn(),
  requestErrorContext: vi.fn(() => Promise.resolve({ user: { id: "reader" } })),
  env: {
    NODE_ENV: "production",
    APP_MODE: "self-hosted",
    DATABASE_URL: "",
    BETTER_AUTH_SECRET: "",
    CRON_SECRET: undefined as string | undefined,
    WORKFLOW_TARGET_WORLD: undefined as string | undefined,
  },
  world: {
    start: vi.fn(() => Promise.resolve()),
    queue: vi.fn(() => Promise.resolve({ messageId: "msg_1" })),
    createQueueHandler: vi.fn(() => () => Promise.resolve(Response.json({ ok: true }))),
  },
  installedWorld: null as null | {
    createQueueHandler: (prefix: string, handler: unknown) => (request: Request) => Promise<Response>;
  },
}));
vi.mock("@/env", () => ({ env: state.env }));
vi.mock("workflow/runtime", () => ({
  getWorld: () => Promise.resolve(state.world),
  setWorld: (world: typeof state.installedWorld) => {
    state.installedWorld = world;
  },
}));
vi.mock("@/core/observability/server", () => ({ captureException: state.capture }));
vi.mock("@/core/observability/process-errors", () => ({ installProcessErrorHandlers: state.install }));
vi.mock("@/features/auth/request-context", () => ({ requestErrorContext: state.requestErrorContext }));

beforeEach(() => {
  state.install.mockClear();
  state.env.NODE_ENV = "production";
  state.env.APP_MODE = "self-hosted";
  state.env.DATABASE_URL = "postgresql://127.0.0.1:5432/customermates";
  state.env.BETTER_AUTH_SECRET = RANDOM_SECRET;
  state.env.CRON_SECRET = undefined;
  state.env.WORKFLOW_TARGET_WORLD = undefined;
  state.world.start.mockClear();
  state.installedWorld = null;
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercel");
});
afterEach(() => vi.unstubAllEnvs());

describe("instrumentation error reports", () => {
  it("reports errors of the process in production only", async () => {
    await (await import("../instrumentation")).register();
    expect(state.install).toHaveBeenCalledOnce();

    state.env.NODE_ENV = "development";
    await (await import("../instrumentation")).register();
    expect(state.install).toHaveBeenCalledOnce();
  });

  it("names the user of a failed request from its session", async () => {
    const error = new Error("failed");
    const request = { path: "/en/w/acme/home", method: "GET", headers: { cookie: "a=1" } };

    await (
      await import("../instrumentation")
    ).onRequestError(error, request, {
      routerKind: "App Router",
      routePath: "/[locale]/w/[workspace]/home",
      routeType: "render",
      revalidateReason: undefined,
    });

    expect(state.requestErrorContext).toHaveBeenCalledWith(new Headers(request.headers), request.path);
    expect(state.capture).toHaveBeenCalledWith(error, { user: { id: "reader" }, path: request.path });
  });
});

describe("instrumentation workflow queue", () => {
  it("starts the self-hosted world behind the queue key, so an unkeyed queue message is refused", async () => {
    state.env.WORKFLOW_TARGET_WORLD = "@workflow/world-postgres";

    await (await import("../instrumentation")).register();

    expect(state.world.start).toHaveBeenCalledOnce();
    const handler = state.installedWorld?.createQueueHandler("__wkf_workflow_", () => Promise.resolve());
    const response = await handler?.(
      new Request("http://localhost:4000/.well-known/workflow/v1/flow", { method: "POST", body: "{}" }),
    );
    expect(response?.status).toBe(404);
  });

  it("leaves the platform world alone when no target world is configured", async () => {
    await (await import("../instrumentation")).register();

    expect(state.installedWorld).toBeNull();
    expect(state.world.start).not.toHaveBeenCalled();
  });
});

describe("instrumentation database address gate", () => {
  it("refuses to start a production server that has no database address", async () => {
    state.env.DATABASE_URL = "";

    await expect((await import("../instrumentation")).register()).rejects.toThrow(
      /Customermates does not start: DATABASE_URL is not set/u,
    );
    expect(state.install).not.toHaveBeenCalled();
  });

  it("names everything that is missing at once", async () => {
    state.env.DATABASE_URL = "";
    state.env.BETTER_AUTH_SECRET = "";

    await expect((await import("../instrumentation")).register()).rejects.toThrow(
      /DATABASE_URL is not set\..*BETTER_AUTH_SECRET is not set\./u,
    );
  });

  it("builds without a database address", async () => {
    state.env.DATABASE_URL = "";
    vi.stubEnv("NEXT_PHASE", "phase-production-build");

    await expect((await import("../instrumentation")).register()).resolves.toBeUndefined();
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
