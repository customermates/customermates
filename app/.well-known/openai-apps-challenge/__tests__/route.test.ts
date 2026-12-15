import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({ OPENAI_APPS_CHALLENGE: undefined as string | undefined }));

vi.mock("@/env", () => ({ env: mockEnv }));

import { dynamic, GET } from "../route";

describe("OpenAI Apps domain verification challenge", () => {
  beforeEach(() => {
    mockEnv.OPENAI_APPS_CHALLENGE = undefined;
  });

  it("serves the configured token as plain text without caching", async () => {
    mockEnv.OPENAI_APPS_CHALLENGE = "challenge-token-123";

    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("challenge-token-123");
  });

  it("answers 404 that no cache keeps once the token is set", async () => {
    const response = GET();

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("challenge");
  });

  it("reads the token on every request instead of at build time", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("is reached without the proxy's auth and locale handling", () => {
    const proxy = readFileSync(new URL("../../../../proxy.ts", import.meta.url), "utf8");

    expect(proxy).toContain("\\\\.well-known(?:/|$)");
  });
});
