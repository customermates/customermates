import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({ CRON_SECRET: undefined as string | undefined }));

vi.mock("@/env", () => ({ env: mockEnv }));

import { cronRequestRefusal } from "../cron-authorization";

const CRON_ROUTES = join(process.cwd(), "app", "api", "cron");

function request(authorization?: string) {
  return new Request("http://localhost:4000/api/cron/lifecycle", {
    headers: authorization === undefined ? {} : { authorization },
  });
}

beforeEach(() => {
  mockEnv.CRON_SECRET = "cron-secret-for-this-test";
});

describe("cron request authorization", () => {
  it("admits the configured bearer secret", () => {
    expect(cronRequestRefusal(request("Bearer cron-secret-for-this-test"))).toBeNull();
  });

  it.each([undefined, "", "Bearer", "Bearer wrong", "Bearer cron-secret-for-this-tes", "cron-secret-for-this-test"])(
    "answers 401 to the authorization header %j",
    (authorization) => {
      expect(cronRequestRefusal(request(authorization))?.status).toBe(401);
    },
  );

  it.each([undefined, ""])("answers 401 to every request while the secret is %j", (secret) => {
    mockEnv.CRON_SECRET = secret;

    expect(cronRequestRefusal(request("Bearer "))?.status).toBe(401);
    expect(cronRequestRefusal(request("Bearer undefined"))?.status).toBe(401);
  });

  it("is the first statement of every cron route", () => {
    const routes = readdirSync(CRON_ROUTES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const source = readFileSync(join(CRON_ROUTES, route, "route.ts"), "utf8");
      const handler = source.slice(source.indexOf("export async function GET"));
      expect(handler, route).toMatch(
        /^export async function GET\(req: Request\) \{\n {2}const refused = cronRequestRefusal\(req\);\n {2}if \(refused\) return refused;\n/u,
      );
      expect(source, route).not.toContain("env.CRON_SECRET");
    }
  });
});
