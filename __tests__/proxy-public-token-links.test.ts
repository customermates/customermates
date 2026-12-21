import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";

const intlMiddleware = vi.hoisted(() => vi.fn(() => NextResponse.next()));

vi.mock("next-intl/middleware", () => ({ default: () => intlMiddleware }));
vi.mock("@/env", () => ({
  env: { APP_MODE: "cloud", AUTH_ALLOWED_HOSTS: ["localhost:4000"], BASE_URL: "http://localhost:4000" },
}));
vi.mock("@/features/auth/better-auth", () => ({ auth: { api: { getSession: vi.fn() } } }));

import proxy, { config } from "@/proxy";

function matches(url: string) {
  return unstable_doesMiddlewareMatch({
    config: config as Parameters<typeof unstable_doesMiddlewareMatch>[0]["config"],
    url,
  });
}

describe("public token links pasted with sentence punctuation", () => {
  it.each([
    ["/en/book/CnoXC1Gjvp20BzDhR15k__nb.", "/en/book/CnoXC1Gjvp20BzDhR15k__nb"],
    ["/de/book/CnoXC1Gjvp20BzDhR15k__nb.", "/de/book/CnoXC1Gjvp20BzDhR15k__nb"],
    ["/book/CnoXC1Gjvp20BzDhR15k__nb.", "/book/CnoXC1Gjvp20BzDhR15k__nb"],
    ["/de/book/manage/AbC-_9xyz),", "/de/book/manage/AbC-_9xyz"],
    ["/en/f/0123abcd%E2%80%9D", "/en/f/0123abcd"],
    ["/p/0123abcd!", "/p/0123abcd"],
    ["/invitation/Xy_z-12:", "/invitation/Xy_z-12"],
  ])("redirects %s permanently to the clean link", async (path, clean) => {
    expect(matches(path)).toBe(true);

    const response = await proxy(new NextRequest(`http://localhost:4000${path}`));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`http://localhost:4000${clean}`);
  });

  it("serves a link with a trailing question mark as it is, since the mark only opens an empty query", async () => {
    const response = await proxy(new NextRequest("http://localhost:4000/invitation/Xy_z-12?"));

    expect(response.status).not.toBe(308);
  });

  it("keeps the query of an embedded form", async () => {
    const response = await proxy(new NextRequest("http://localhost:4000/en/f/0123abcd.?embed=1"));

    expect(response.headers.get("location")).toBe("http://localhost:4000/en/f/0123abcd?embed=1");
  });

  it("sends a form post to the clean link with its method kept", async () => {
    const response = await proxy(new NextRequest("http://localhost:4000/en/book/abc.", { method: "POST" }));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("http://localhost:4000/en/book/abc");
  });

  it("serves a clean link as it is", async () => {
    intlMiddleware.mockClear();

    const response = await proxy(new NextRequest("http://localhost:4000/en/book/CnoXC1Gjvp20BzDhR15k__nb"));

    expect(response.headers.get("location")).toBeNull();
    expect(intlMiddleware).toHaveBeenCalledOnce();
  });
});
