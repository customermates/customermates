import { describe, expect, it } from "vitest";

import { TokenBucketRateLimiter } from "../token-bucket-rate-limiter";

describe("TokenBucketRateLimiter", () => {
  it("admits several units only when all of them fit and names the wait for exactly those", () => {
    let now = 0;
    const limiter = new TokenBucketRateLimiter(30, 60_000, 10, () => now);

    expect(limiter.admit("a", 20)).toEqual({ allowed: true });
    expect(limiter.admit("a", 20)).toEqual({ allowed: false, retryAfterSeconds: 20 });
    expect(limiter.admit("a", 10)).toEqual({ allowed: true });
    expect(limiter.admit("a")).toEqual({ allowed: false, retryAfterSeconds: 2 });

    now = 40_000;
    expect(limiter.admit("a", 20)).toEqual({ allowed: true });
  });
});
