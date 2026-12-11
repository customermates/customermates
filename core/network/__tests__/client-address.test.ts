import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  VERCEL_ENV: undefined as "production" | "preview" | "development" | undefined,
  TRUSTED_PROXY_HOPS: 1,
}));

vi.mock("@/env", () => ({ env: mockEnv }));

import {
  CLIENT_ADDRESS_HEADER,
  authIpAddressOptions,
  clientAddress,
  withClientAddress,
  withClientAddressHeader,
} from "../client-address";
import { requestAddress } from "../request-address";
import { resolveTrustedProxyHops } from "@/core/config/environment";

const headers = (values: Record<string, string>) => new Headers(values);

beforeEach(() => {
  mockEnv.VERCEL_ENV = undefined;
  mockEnv.TRUSTED_PROXY_HOPS = 1;
});

describe("clientAddress", () => {
  it("ignores X-Real-IP off the platform, where any client can send it", () => {
    expect(clientAddress(headers({ "x-real-ip": "198.51.100.7" }))).toBeNull();
    expect(clientAddress(headers({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.9" }))).toBe(
      "203.0.113.9",
    );
  });

  it("takes the entry the one trusted proxy appended, not what the client put in front of it", () => {
    expect(clientAddress(headers({ "x-forwarded-for": "198.51.100.1, 198.51.100.2, 203.0.113.9" }))).toBe(
      "203.0.113.9",
    );
  });

  it("counts from the right by the configured number of proxies", () => {
    mockEnv.TRUSTED_PROXY_HOPS = 2;

    expect(clientAddress(headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9, 10.0.0.2" }))).toBe("203.0.113.9");
    expect(clientAddress(headers({ "x-forwarded-for": "203.0.113.9" }))).toBeNull();
  });

  it("trusts no forwarded header when clients reach the port directly", () => {
    mockEnv.TRUSTED_PROXY_HOPS = 0;

    expect(clientAddress(headers({ "x-forwarded-for": "203.0.113.9", "x-real-ip": "203.0.113.9" }))).toBeNull();
  });

  it("keeps the platform headers on the platform that sets them", () => {
    mockEnv.VERCEL_ENV = "production";

    expect(clientAddress(headers({ "x-vercel-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.7" }))).toBe(
      "203.0.113.9",
    );
    expect(clientAddress(headers({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
  });

  it("has no address for a request whose address cannot be known, instead of one key shared by everyone", () => {
    expect(requestAddress(new Request("http://localhost", { headers: { "x-real-ip": "198.51.100.7" } }))).toBeNull();
    expect(requestAddress(new Request("http://localhost", { headers: { "x-forwarded-for": "203.0.113.9" } }))).toBe(
      "203.0.113.9",
    );
  });
});

describe("the address header handed to the sign-in library", () => {
  it("replaces a client-sent value with the resolved address", () => {
    const result = withClientAddressHeader(
      headers({ [CLIENT_ADDRESS_HEADER]: "198.51.100.1", "x-forwarded-for": "198.51.100.2, 203.0.113.9" }),
    );

    expect(result.get(CLIENT_ADDRESS_HEADER)).toBe("203.0.113.9");
  });

  it("removes a client-sent value when no address is known", () => {
    mockEnv.TRUSTED_PROXY_HOPS = 0;
    const request = withClientAddress(
      new Request("http://localhost/api/auth/sign-in/email", {
        method: "POST",
        body: "{}",
        headers: { [CLIENT_ADDRESS_HEADER]: "198.51.100.1", "x-forwarded-for": "203.0.113.9" },
      }),
    );

    expect(request.headers.has(CLIENT_ADDRESS_HEADER)).toBe(false);
    expect(request.method).toBe("POST");
  });
});

describe("address options for the sign-in library", () => {
  it("reads only the header the application sets", () => {
    expect(authIpAddressOptions()).toEqual({ ipAddressHeaders: [CLIENT_ADDRESS_HEADER], disableIpTracking: false });
  });

  it("turns off its per-address limits when no address can be known, instead of one bucket that anyone can fill for everyone", () => {
    mockEnv.TRUSTED_PROXY_HOPS = 0;

    expect(authIpAddressOptions().disableIpTracking).toBe(true);
  });

  it("keeps them on the platform, whatever the setting", () => {
    mockEnv.TRUSTED_PROXY_HOPS = 0;
    mockEnv.VERCEL_ENV = "production";

    expect(authIpAddressOptions().disableIpTracking).toBe(false);
  });

  it("gives behind a proxy that appends to a client-sent header every client its own address", () => {
    const behindNginx = (forged: string) =>
      withClientAddressHeader(headers({ "x-forwarded-for": `${forged}, 203.0.113.9` })).get(CLIENT_ADDRESS_HEADER);

    expect(behindNginx("198.51.100.1")).toBe("203.0.113.9");
    expect(behindNginx("198.51.100.2")).toBe("203.0.113.9");
    expect(
      withClientAddressHeader(headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.10" })).get(CLIENT_ADDRESS_HEADER),
    ).toBe("203.0.113.10");
  });
});

describe("TRUSTED_PROXY_HOPS", () => {
  it("defaults to one proxy and accepts zero", () => {
    expect(resolveTrustedProxyHops(undefined)).toBe(1);
    expect(resolveTrustedProxyHops(" ")).toBe(1);
    expect(resolveTrustedProxyHops("0")).toBe(0);
    expect(resolveTrustedProxyHops("2")).toBe(2);
  });

  it.each(["-1", "1.5", "one", "100"])("refuses %s", (value) => {
    expect(() => resolveTrustedProxyHops(value)).toThrow("TRUSTED_PROXY_HOPS");
  });
});
