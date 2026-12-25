import type { PlanUsageLimits } from "@/core/commercial/plan-catalog";
import type { ApiRateLimitRepo } from "./api-rate-limit.repo";

import { DAY_MS, MINUTE_MS } from "@/core/utils/date";

export type ApiRateLimitRefusal = {
  window: "minute" | "day";
  limit: number;
  retryAfterSeconds: number;
};

function windowStart(now: Date, size: number): Date {
  return new Date(Math.floor(now.getTime() / size) * size);
}

export function apiDayWindowStart(now: Date = new Date()): Date {
  return windowStart(now, DAY_MS);
}

export class ApiRateLimitService {
  constructor(
    private readonly repo: ApiRateLimitRepo,
    private readonly limits: (companyId: string) => Promise<PlanUsageLimits | null>,
  ) {}

  async admit(companyId: string, units = 1, now: Date = new Date()): Promise<ApiRateLimitRefusal | null> {
    const limits = await this.limits(companyId);
    if (!limits) return null;
    const minute = windowStart(now, MINUTE_MS);
    const day = windowStart(now, DAY_MS);
    const windows = [
      { window: "minute" as const, windowStart: minute },
      { window: "day" as const, windowStart: day },
    ];
    const counts = await this.repo.incrementWindowsUnscoped(companyId, windows, units);
    const count = (window: "minute" | "day") => counts.find((entry) => entry.window === window)?.count ?? 0;
    if (count("minute") === units) await this.repo.pruneWindowsUnscoped(companyId, new Date(day.getTime() - DAY_MS));
    const overDay = count("day") > limits.apiRequestsPerDay;
    const overMinute = count("minute") > limits.apiRequestsPerMinute;
    if (units > 1 && (overDay || overMinute)) await this.repo.incrementWindowsUnscoped(companyId, windows, 1 - units);
    if (overDay) {
      return {
        window: "day",
        limit: limits.apiRequestsPerDay,
        retryAfterSeconds: Math.max(1, Math.ceil((day.getTime() + DAY_MS - now.getTime()) / 1000)),
      };
    }
    if (overMinute) {
      return {
        window: "minute",
        limit: limits.apiRequestsPerMinute,
        retryAfterSeconds: Math.max(1, Math.ceil((minute.getTime() + MINUTE_MS - now.getTime()) / 1000)),
      };
    }
    return null;
  }
}
