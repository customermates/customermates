import { env } from "@/env";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({ getLocale: () => Promise.resolve("en") }));
vi.mock("next/headers", () => ({ headers: () => Promise.reject(new Error("outside a request")) }));

import type { ApiRateLimitRepo, ApiRateLimitWindowKind } from "../api-rate-limit.repo";

import { FREE_PLAN_USAGE_LIMITS } from "@/core/commercial/plan-catalog";
import { ApiRateLimitExceededError } from "@/core/auth/api-rate-limit-exceeded-error";

import { ApiRateLimitService, apiDayWindowStart as dayOf } from "../api-rate-limit.service";
import { IntegrationRequestLimiter } from "../integration-request-limiter";

function memoryRepo() {
  const counts = new Map<string, number>();
  const prune = vi.fn().mockResolvedValue(undefined);
  const repo: ApiRateLimitRepo = {
    incrementWindowsUnscoped: (companyId, windows, units) =>
      Promise.resolve(
        windows.map(({ window, windowStart }: { window: ApiRateLimitWindowKind; windowStart: Date }) => {
          const key = `${companyId}:${window}:${windowStart.toISOString()}`;
          counts.set(key, (counts.get(key) ?? 0) + units);
          return { window, count: counts.get(key) ?? 0 };
        }),
      ),
    pruneWindowsUnscoped: prune,
  };
  return { repo, prune };
}

describe("API and MCP rate limit", () => {
  it("allows 30 requests per minute and answers the 31st with the seconds until the next minute", async () => {
    const { repo, prune } = memoryRepo();
    const service = new ApiRateLimitService(repo, () => Promise.resolve(FREE_PLAN_USAGE_LIMITS));
    const now = new Date("2026-11-07T10:00:45.000Z");

    for (let index = 0; index < 30; index++) expect(await service.admit("company", 1, now)).toBeNull();
    expect(await service.admit("company", 1, now)).toEqual({ window: "minute", limit: 30, retryAfterSeconds: 15 });
    expect(await service.admit("company", 1, new Date("2026-11-07T10:01:00.000Z"))).toBeNull();
    expect(prune).toHaveBeenCalledTimes(2);
  });

  it("counts several units at once and still prunes at the start of a minute", async () => {
    const { repo, prune } = memoryRepo();
    const service = new ApiRateLimitService(repo, () => Promise.resolve(FREE_PLAN_USAGE_LIMITS));
    const now = new Date("2026-11-07T10:00:45.000Z");

    expect(await service.admit("company", 20, now)).toBeNull();
    expect(await service.admit("company", 10, now)).toBeNull();
    expect(await service.admit("company", 1, now)).toMatchObject({ window: "minute", limit: 30 });
    expect(prune).toHaveBeenCalledOnce();
  });

  it("counts a refused bundle once, so it does not use up the day", async () => {
    const { repo } = memoryRepo();
    const service = new ApiRateLimitService(repo, () => Promise.resolve(FREE_PLAN_USAGE_LIMITS));
    const now = new Date("2026-11-07T10:00:45.000Z");
    const nextMinute = new Date("2026-11-07T10:01:00.000Z");

    expect(await service.admit("company", 20, now)).toBeNull();
    for (let index = 0; index < 10; index++)
      expect(await service.admit("company", 20, now)).toEqual({ window: "minute", limit: 30, retryAfterSeconds: 15 });

    expect(await repo.incrementWindowsUnscoped("company", [{ window: "day", windowStart: dayOf(now) }], 0)).toEqual([
      { window: "day", count: 30 },
    ]);
    expect(await service.admit("company", 20, nextMinute)).toBeNull();
  });

  it("allows 200 requests per day across minutes", async () => {
    const { repo } = memoryRepo();
    const service = new ApiRateLimitService(repo, () => Promise.resolve(FREE_PLAN_USAGE_LIMITS));
    const start = Date.parse("2026-11-07T00:00:00.000Z");

    for (let index = 0; index < 200; index++)
      expect(await service.admit("company", 1, new Date(start + Math.floor(index / 5) * 60_000))).toBeNull();
    const refused = await service.admit("company", 1, new Date("2026-11-07T23:00:00.000Z"));
    expect(refused).toEqual({ window: "day", limit: 200, retryAfterSeconds: 3_600 });
  });

  it("does not count or limit workspaces without Free limits", async () => {
    const { repo } = memoryRepo();
    const increment = vi.spyOn(repo, "incrementWindowsUnscoped");
    const service = new ApiRateLimitService(repo, () => Promise.resolve(null));

    expect(await service.admit("company")).toBeNull();
    expect(increment).not.toHaveBeenCalled();
  });

  it("counts one HTTP request once even when several interactors resolve the user", async () => {
    const admit = vi.fn().mockResolvedValue(null);
    const request = {};
    const limiter = new IntegrationRequestLimiter({ admit }, () => Promise.resolve(request));

    await limiter.admit("company");
    await limiter.admit("company");

    expect(admit).toHaveBeenCalledOnce();
  });

  it("throws a 429 error that names the limit, the retry time and the Starter upgrade", async () => {
    const limiter = new IntegrationRequestLimiter(
      { admit: () => Promise.resolve({ window: "minute", limit: 10, retryAfterSeconds: 12 }) },
      () => Promise.resolve(null),
    );

    const error = await limiter.admit("company").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRateLimitExceededError);
    expect((error as ApiRateLimitExceededError).retryAfterSeconds).toBe(12);
    const refused = error as ApiRateLimitExceededError;
    expect(refused.upgrade).toEqual({
      plan: "Starter",
      price: "€12",
      url: `${env.BASE_URL}/dashboard?open=${encodeURIComponent("/settings/billing?plan=starter")}`,
    });
    expect(refused.message).toBe(
      "This Customermates workspace is on the Free plan, which allows 10 API and MCP requests per minute, and that limit is reached. Retry in 12 seconds. " +
        "Tell the user that the Free plan is for trying Customermates and limits how much an AI agent or integration can do. Starter (€12 per user per month) removes the request limit for the API and MCP and adds teams, Mate, routines and webhooks. " +
        `A workspace admin can upgrade here: ${refused.upgrade.url}`,
    );
  });
});
