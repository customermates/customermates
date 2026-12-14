import { describe, expect, it, vi } from "vitest";

import { publicOAuthMetadata, withoutApiKey } from "../oauth-discovery-request";

const URL_ = "https://customermates.com/.well-known/oauth-protected-resource";

describe("public OAuth discovery documents", () => {
  it("hand the auth library the request without the API key a client sends on every call (20 Nov: five 403s reported as errors)", async () => {
    const handler = vi.fn((request: Request) =>
      Promise.resolve(new Response(JSON.stringify({ sawApiKey: request.headers.has("x-api-key") }), { status: 200 })),
    );
    const request = new Request(URL_, {
      headers: { "x-api-key": "cm_live_example", accept: "application/json" },
    });

    const response = await publicOAuthMetadata(handler)(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sawApiKey: false });
    const forwarded = handler.mock.calls[0][0];
    expect(forwarded.url).toBe(URL_);
    expect(forwarded.method).toBe("GET");
    expect(forwarded.headers.get("accept")).toBe("application/json");
  });

  it("advertise no userinfo or JWKS endpoint, because neither is served", async () => {
    const metadata = {
      issuer: "https://customermates.com",
      authorization_endpoint: "https://customermates.com/api/auth/mcp/authorize",
      token_endpoint: "https://customermates.com/api/auth/mcp/token",
      userinfo_endpoint: "https://customermates.com/api/auth/mcp/userinfo",
      jwks_uri: "https://customermates.com/api/auth/mcp/jwks",
      registration_endpoint: "https://customermates.com/api/auth/mcp/register",
    };
    const handler = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(metadata), {
          status: 200,
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        }),
      ),
    );

    const response = await publicOAuthMetadata(handler)(new Request(URL_));
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(body).not.toHaveProperty("userinfo_endpoint");
    expect(body).not.toHaveProperty("jwks_uri");
    expect(body).toMatchObject({
      authorization_endpoint: metadata.authorization_endpoint,
      token_endpoint: metadata.token_endpoint,
      registration_endpoint: metadata.registration_endpoint,
    });
  });

  it("pass a request without an API key through unchanged", () => {
    const request = new Request(URL_, {
      headers: { accept: "application/json" },
    });

    expect(withoutApiKey(request)).toBe(request);
  });
});
