import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({ VERCEL_ENV: undefined as string | undefined, TRUSTED_PROXY_HOPS: 1 }));

vi.mock("@/env", () => ({ env: mockEnv }));

import { CLIENT_ADDRESS_HEADER } from "@/core/network/client-address";

import { MCP_CLIENT_REGISTRATIONS_PER_HOUR, admitMcpClientRegistration } from "../mcp-client-registration-limit";

const from = (address: string) => new Headers({ [CLIENT_ADDRESS_HEADER]: address });

function registerUntilRefused(headers: Headers | undefined): number {
  let registered = 0;
  while (registered < 1_000 && admitMcpClientRegistration(headers).allowed) registered += 1;
  return registered;
}

describe("the limit on MCP client registrations", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockEnv.TRUSTED_PROXY_HOPS = 1;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stops a flood from one address and leaves the others alone", () => {
    expect(registerUntilRefused(from("203.0.113.1"))).toBe(MCP_CLIENT_REGISTRATIONS_PER_HOUR);
    expect(admitMcpClientRegistration(from("203.0.113.2"))).toEqual({ allowed: true });
  });

  it.each([
    ["the /64 network of an IPv6 address", "2001:db8:1:2::1", "2001:DB8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:3::1"],
    ["an IPv4 address written as IPv6", "203.0.113.5", "::ffff:203.0.113.5", "::ffff:203.0.113.6"],
  ])("counts %s as one address", (_label, address, sameVisitor, otherVisitor) => {
    expect(registerUntilRefused(from(address))).toBe(MCP_CLIENT_REGISTRATIONS_PER_HOUR);
    expect(admitMcpClientRegistration(from(sameVisitor)).allowed).toBe(false);
    expect(admitMcpClientRegistration(from(otherVisitor)).allowed).toBe(true);
  });

  it("never stops a launch that registers steadily from one address for a whole day", () => {
    const everySeconds = 3_600 / MCP_CLIENT_REGISTRATIONS_PER_HOUR;
    for (let sent = 0; sent < 24 * MCP_CLIENT_REGISTRATIONS_PER_HOUR; sent += 1) {
      expect(admitMcpClientRegistration(from("203.0.113.3")).allowed).toBe(true);
      vi.advanceTimersByTime(everySeconds * 1_000);
    }
  });

  it("opens again after seconds, not after an hour of silence", () => {
    registerUntilRefused(from("203.0.113.4"));
    const refused = admitMcpClientRegistration(from("203.0.113.4"));
    if (refused.allowed) throw new Error("expected a refusal");
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(12);

    vi.advanceTimersByTime(refused.retryAfterSeconds * 1_000);

    expect(admitMcpClientRegistration(from("203.0.113.4")).allowed).toBe(true);
  });

  it("counts requests without a known address together, and nobody where the server cannot tell visitors apart", () => {
    expect(registerUntilRefused(undefined)).toBe(MCP_CLIENT_REGISTRATIONS_PER_HOUR);
    mockEnv.TRUSTED_PROXY_HOPS = 0;
    expect(registerUntilRefused(undefined)).toBe(1_000);
  });
});
