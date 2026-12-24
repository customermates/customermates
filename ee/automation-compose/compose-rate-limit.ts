import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { HOUR_MS } from "@/core/utils/date";

export const COMPOSE_SENTENCES_PER_HOUR = 20;

export const composeRateLimiter = new TokenBucketRateLimiter(COMPOSE_SENTENCES_PER_HOUR, HOUR_MS);

export function composeRateLimitKey(companyId: string, userId: string): string {
  return `${companyId}:${userId}`;
}
