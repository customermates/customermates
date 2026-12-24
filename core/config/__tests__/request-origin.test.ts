import { isCsrfOriginAllowed } from "next/dist/server/app-render/csrf-protection";
import { describe, expect, it } from "vitest";

import {
  addDomain,
  fullyQualifiedHostAliases,
  isVercelDeployment,
  matchesHostPattern,
  normalizeBaseUrl,
  normalizeVercelHostname,
  resolveRequestOrigin,
  resolveStrictBoolean,
} from "../request-origin";

describe("resolveStrictBoolean", () => {
  it.each([undefined, "", "   ", "false", " false "])("reads %j as off", (value) => {
    expect(resolveStrictBoolean("PAUSED", value)).toBe(false);
  });

  it.each(["true", " true "])("reads %j as on", (value) => {
    expect(resolveStrictBoolean("PAUSED", value)).toBe(true);
  });

  it.each(["TRUE", "1", "yes", "on"])("refuses %j and names the variable", (value) => {
    expect(() => resolveStrictBoolean("PAUSED", value)).toThrow('PAUSED must be configured as "true" or "false"');
  });
});

describe("normalizeBaseUrl", () => {
  it("answers the origin of a public address", () => {
    expect(normalizeBaseUrl("https://www.example.com/")).toBe("https://www.example.com");
    expect(normalizeBaseUrl(" http://localhost:4000 ")).toBe("http://localhost:4000");
  });

  it.each([
    ["not an address", "must be a valid absolute URL"],
    ["ftp://www.example.com", "must use http or https"],
    ["https://www.example.com/path", "must be an origin"],
    ["https://www.example.com/?a=1", "must be an origin"],
    ["https://name:word@www.example.com", "must be an origin"],
  ])("refuses %j", (value, message) => {
    expect(() => normalizeBaseUrl(value)).toThrow(`BASE_URL ${message}`);
    expect(() => normalizeBaseUrl(value, "OTHER_URL")).toThrow(`OTHER_URL ${message}`);
  });
});

describe("normalizeVercelHostname", () => {
  it("answers the hostname of a deployment", () => {
    expect(normalizeVercelHostname(" example-a1b2c3-team.vercel.app ", "VERCEL_URL")).toBe(
      "example-a1b2c3-team.vercel.app",
    );
    expect(normalizeVercelHostname(undefined, "VERCEL_URL")).toBeUndefined();
    expect(normalizeVercelHostname(" ", "VERCEL_URL")).toBeUndefined();
  });

  it.each([
    ["https://example.vercel.app", "must be a hostname without a protocol"],
    ["preview.example.com", "must be a vercel.app hostname without a port"],
    ["example.vercel.app:8443", "must be a vercel.app hostname without a port"],
    ["example.vercel.app/path", "must be an origin"],
  ])("refuses %j", (value, message) => {
    expect(() => normalizeVercelHostname(value, "VERCEL_URL")).toThrow(`VERCEL_URL ${message}`);
  });
});

describe("isVercelDeployment", () => {
  it("knows a deployment by either variable", () => {
    expect(isVercelDeployment({ VERCEL: "1" })).toBe(true);
    expect(isVercelDeployment({ VERCEL_ENV: "preview" })).toBe(true);
    expect(isVercelDeployment({ VERCEL: "0", VERCEL_ENV: " " })).toBe(false);
    expect(isVercelDeployment({})).toBe(false);
  });
});

describe("addDomain", () => {
  function hostsOf(value: string | null | undefined): string[] {
    const hosts = new Set<string>();
    addDomain(hosts, value);
    return [...hosts];
  }

  it("adds a domain with its subdomains, whichever way it is written", () => {
    expect(hostsOf("example.com")).toEqual(["example.com", "*.example.com"]);
    expect(hostsOf(" https://example.com/ ")).toEqual(["example.com", "*.example.com"]);
  });

  it("adds a host with a port and the own machine alone", () => {
    expect(hostsOf("https://example.com:8443")).toEqual(["example.com:8443"]);
    expect(hostsOf("http://localhost")).toEqual(["localhost"]);
    expect(hostsOf("http://127.0.0.1")).toEqual(["127.0.0.1"]);
    expect(hostsOf("http://[::1]")).toEqual(["[::1]"]);
  });

  it("adds nothing for an empty value", () => {
    expect([undefined, null, "", " "].flatMap(hostsOf)).toEqual([]);
  });
});

describe("matchesHostPattern", () => {
  it("lets a star stand for exactly one label", () => {
    expect(matchesHostPattern("www.example.com", "*.example.com")).toBe(true);
    expect(matchesHostPattern("WWW.Example.com", "*.example.com")).toBe(true);
    expect(matchesHostPattern("example.com", "*.example.com")).toBe(false);
    expect(matchesHostPattern(".example.com", "*.example.com")).toBe(false);
    expect(matchesHostPattern("a.b.example.com", "*.example.com")).toBe(false);
  });

  it("takes everything else literally, the port included", () => {
    expect(matchesHostPattern("localhost:4000", "localhost:4000")).toBe(true);
    expect(matchesHostPattern("localhost:4001", "localhost:4000")).toBe(false);
    expect(matchesHostPattern("www.example.com:8443", "*.example.com")).toBe(false);
    expect(matchesHostPattern("wwwxexample.com", "www.example.com")).toBe(false);
    expect(matchesHostPattern("www.example.com.attacker.example", "*.example.com")).toBe(false);
  });
});

describe("fullyQualifiedHostAliases", () => {
  it("lets Server Actions through from the fully qualified form of an allowed host and nothing else", () => {
    const allowedOrigins = fullyQualifiedHostAliases([
      "example.com",
      "*.example.com",
      "localhost:3000",
      "127.0.0.1:3000",
      "example.org.",
    ]);

    expect(allowedOrigins).toEqual(["example.com."]);
    expect(isCsrfOriginAllowed("example.com.", [])).toBe(false);
    expect(isCsrfOriginAllowed("example.com.", allowedOrigins)).toBe(true);
    expect(isCsrfOriginAllowed("attacker.example.", allowedOrigins)).toBe(false);
    expect(isCsrfOriginAllowed("example.com.attacker.example", allowedOrigins)).toBe(false);
  });

  it("keeps the port", () => {
    expect(fullyQualifiedHostAliases(["example.com:8443"])).toEqual(["example.com.:8443"]);
  });
});

describe("resolveRequestOrigin", () => {
  const fallback = "https://example.com";
  const allowedHosts = ["example.com", "*.example.com", "example-a1b2c3-team.vercel.app", "localhost:4000"];

  it.each([
    ["https://www.example.com/en/dashboard", "https://www.example.com"],
    ["https://example-a1b2c3-team.vercel.app/en/dashboard?a=1", "https://example-a1b2c3-team.vercel.app"],
    ["http://localhost:4000/en", "http://localhost:4000"],
  ])("keeps the origin of an allowed host: %s", (requestUrl, origin) => {
    expect(resolveRequestOrigin(requestUrl, allowedHosts, fallback)).toBe(origin);
  });

  it.each([
    "https://attacker.example/en/dashboard",
    "https://a.b.example.com/en/dashboard",
    "http://www.example.com/en/dashboard",
    "ftp://www.example.com/en/dashboard",
    "not an address",
  ])("answers the fallback for %s", (requestUrl) => {
    expect(resolveRequestOrigin(requestUrl, allowedHosts, fallback)).toBe(fallback);
  });
});
