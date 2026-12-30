import { normalizeIP } from "@better-auth/core/utils/ip";

import { authIpAddressOptions, CLIENT_ADDRESS_HEADER } from "@/core/network/client-address";
import { TokenBucketRateLimiter, type RateLimitAdmission } from "@/core/network/token-bucket-rate-limiter";
import { HOUR_MS } from "@/core/utils/date";

export const MCP_CLIENT_REGISTRATIONS_PER_HOUR = 300;

const registrations = new TokenBucketRateLimiter(MCP_CLIENT_REGISTRATIONS_PER_HOUR, HOUR_MS);

export function admitMcpClientRegistration(headers: Headers | undefined): RateLimitAdmission {
  if (authIpAddressOptions().disableIpTracking) return { allowed: true };
  return registrations.admit(normalizeIP(headers?.get(CLIENT_ADDRESS_HEADER) ?? "unknown"));
}
