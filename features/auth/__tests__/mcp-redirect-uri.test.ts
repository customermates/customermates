import { describe, expect, it } from "vitest";

import {
  MCP_CLIENT_METADATA_MAX_BYTES,
  MCP_REDIRECT_URI_MAX_LENGTH,
  MCP_REDIRECT_URIS_MAX_COUNT,
  isUsableMcpRedirectUri,
  mcpClientRegistrationRefusal,
  mcpRedirectUriProblem,
} from "@/features/auth/mcp-redirect-uri";

describe("MCP client redirect URIs", () => {
  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect?x=1",
    "http://localhost:54545/callback",
    "http://127.0.0.1:1455/auth/callback",
    "http://[::1]:8080/callback",
    "http://localhost/callback",
    "cursor://anysphere.cursor-mcp/oauth/callback",
    "com.example.app:/oauth/callback",
  ])("accepts %s", (uri) => {
    expect(mcpRedirectUriProblem(uri)).toBeNull();
    expect(isUsableMcpRedirectUri(uri)).toBe(true);
  });

  it.each([
    ["a relative path", "/dashboard"],
    ["a word", "not a uri"],
    ["an encoded script scheme, which is a relative reference", "javascript%3Aalert(1)"],
    ["a file URL", "file:///etc/passwd"],
    ["a blob URL", "blob:http://localhost:4000/x"],
    ["a script URL", "javascript:alert(1)"],
    ["a data URL", "data:text/html,hi"],
    ["plain http to another host", "http://evil.example/cb"],
    ["plain http to a host that only starts like localhost", "http://localhost.evil.example/cb"],
    ["user credentials before the host", "https://localhost:4000@evil.example/cb"],
    ["a fragment", "https://client.example/cb#token"],
    ["an empty fragment", "https://client.example/cb#"],
    ["a comma", "https://client.example/cb?a=1,2"],
    ["a line break", "https://client.example/c\nb"],
    ["leading whitespace", " https://client.example/cb"],
    ["an unknown scheme without a dot", "myapp://callback"],
    ["an empty string", ""],
  ])("refuses %s", (_label, uri) => {
    expect(mcpRedirectUriProblem(uri)).toEqual(expect.any(String));
    expect(isUsableMcpRedirectUri(uri)).toBe(false);
  });

  it("refuses a redirect URI longer than the cap and accepts one at the cap", () => {
    const prefix = "https://client.example/";
    const atCap = prefix + "a".repeat(MCP_REDIRECT_URI_MAX_LENGTH - prefix.length);

    expect(MCP_REDIRECT_URI_MAX_LENGTH).toBe(2048);
    expect(mcpRedirectUriProblem(atCap)).toBeNull();
    expect(mcpRedirectUriProblem(`${atCap}a`)).toMatch(/at most 2048 characters/);
  });
});

describe("MCP dynamic client registration", () => {
  it("lets a registration with acceptable redirect URIs through", () => {
    expect(
      mcpClientRegistrationRefusal({
        redirect_uris: ["https://client.example/cb", "http://127.0.0.1:3000/cb"],
        token_endpoint_auth_method: "none",
      }),
    ).toBeNull();
  });

  it("leaves a body without redirect URIs to the registration endpoint's own checks", () => {
    expect(mcpClientRegistrationRefusal({ client_name: "x" })).toBeNull();
    expect(mcpClientRegistrationRefusal(null)).toBeNull();
  });

  it("refuses the whole registration when one redirect URI is not acceptable", () => {
    expect(mcpClientRegistrationRefusal({ redirect_uris: ["https://client.example/cb", "/dashboard"] })).toEqual({
      error: "invalid_redirect_uri",
      error_description: "A redirect URI must be an absolute URL",
    });
  });

  it("refuses more redirect URIs than the cap", () => {
    const uris = (count: number) => Array.from({ length: count }, (_, i) => `https://client.example/cb/${i}`);

    expect(MCP_REDIRECT_URIS_MAX_COUNT).toBe(10);
    expect(mcpClientRegistrationRefusal({ redirect_uris: uris(MCP_REDIRECT_URIS_MAX_COUNT) })).toBeNull();
    expect(mcpClientRegistrationRefusal({ redirect_uris: uris(MCP_REDIRECT_URIS_MAX_COUNT + 1) })).toMatchObject({
      error: "invalid_redirect_uri",
    });
  });

  it.each([
    ["not a list", { redirect_uris: "https://client.example/cb" }],
    ["a list with a non-string entry", { redirect_uris: [42] }],
  ])("refuses redirect URIs that are %s", (_label, body) => {
    expect(mcpClientRegistrationRefusal(body)).toMatchObject({ error: "invalid_redirect_uri" });
  });

  it("takes metadata up to the cap in bytes, whichever field fills it", () => {
    const withName = (name: string) => ({ redirect_uris: ["https://client.example/cb"], client_name: name });
    const room = MCP_CLIENT_METADATA_MAX_BYTES - JSON.stringify(withName("")).length;
    const refused = { error: "invalid_client_metadata", error_description: expect.stringContaining("16384 bytes") };

    expect(mcpClientRegistrationRefusal(withName("a".repeat(room)))).toBeNull();
    expect(mcpClientRegistrationRefusal(withName("a".repeat(room + 1)))).toEqual(refused);
    expect(mcpClientRegistrationRefusal(withName("ä".repeat(room - 1)))).toEqual(refused);
    expect(mcpClientRegistrationRefusal({ metadata: { note: "a".repeat(20_000) } })).toEqual(refused);
  });

  it("leaves the registration of a real client far below the cap", () => {
    const visualStudioCode = {
      client_name: "Visual Studio Code",
      client_uri: "https://code.visualstudio.com",
      grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code"],
      response_types: ["code"],
      redirect_uris: [
        "https://insiders.vscode.dev/redirect",
        "https://vscode.dev/redirect",
        "http://127.0.0.1/",
        "http://127.0.0.1:33418/",
      ],
      token_endpoint_auth_method: "none",
      application_type: "native",
    };

    expect(mcpClientRegistrationRefusal(visualStudioCode)).toBeNull();
    expect(JSON.stringify(visualStudioCode).length * 10).toBeLessThan(MCP_CLIENT_METADATA_MAX_BYTES);
  });
});
