import { describe, expect, it } from "vitest";

import { pathWithWayBack, signUpWayBack } from "../sign-up-way-back";

const AUTHORIZE =
  "/api/auth/mcp/authorize?client_id=abc&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcallback&prompt=consent";

describe("signUpWayBack", () => {
  it.each([AUTHORIZE, "/connect-agent", "/de/connect-agent"])("keeps %s", (value) => {
    expect(signUpWayBack(value)).toBe(value);
  });

  it.each([
    "/",
    "/dashboard",
    "/connect-agent/other",
    "/api/auth/mcp/authorize/../../sign-out",
    "/api/auth/mcp/token",
    "/de/api/auth/mcp/authorize",
    "//example.com/connect-agent",
    "/\\example.com/connect-agent",
    "https://example.com/connect-agent",
    "connect-agent",
    "javascript:alert(1)",
    `/connect-agent?${"a".repeat(2048)}`,
    ["/connect-agent"],
    undefined,
  ])("leaves out %j", (value) => {
    expect(signUpWayBack(value)).toBeUndefined();
  });

  it("drops what a page address carries behind the hash", () => {
    expect(signUpWayBack("/connect-agent#top")).toBe("/connect-agent");
  });
});

describe("pathWithWayBack", () => {
  it("carries the whole address in one value", () => {
    const path = pathWithWayBack("/auth/signup", AUTHORIZE);

    expect(new URL(path, "https://customermates.com").searchParams.get("callbackURL")).toBe(AUTHORIZE);
  });

  it("leaves the path alone without a way back", () => {
    expect(pathWithWayBack("/auth/signup", undefined)).toBe("/auth/signup");
  });
});
