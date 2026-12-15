import { beforeEach, describe, expect, it, vi } from "vitest";

const metadata = vi.hoisted(() => ({
  handler: vi.fn((request: Request) =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          resource: "http://localhost:4000/api/v1/mcp",
          authorization_servers: [new URL(request.url).origin],
          scopes_supported: ["openid", "profile", "email", "offline_access"],
          bearer_methods_supported: ["header"],
        }),
        { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } },
      ),
    ),
  ),
}));
const mockEnv = vi.hoisted(() => ({ BASE_URL: "http://localhost:4000", APP_MODE: "cloud" as "cloud" | "self-hosted" }));

vi.mock("better-auth/plugins", () => ({ oAuthProtectedResourceMetadata: () => metadata.handler }));
vi.mock("@/features/auth/better-auth", () => ({ auth: {} }));
vi.mock("@/env", () => ({ env: mockEnv }));

import { GET } from "../route";
import { mcpWorkspaceIdFromResource } from "@/features/auth/mcp-resource";

function discover() {
  return GET(new Request("http://localhost:4000/.well-known/oauth-protected-resource/api/v1/mcp/directory"));
}

describe("protected resource metadata of the directory edition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.APP_MODE = "cloud";
  });

  it("names the edition's own URL as the resource and keeps the authorization server of the bare endpoint", async () => {
    const response = await discover();

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      resource: "http://localhost:4000/api/v1/mcp/directory",
      authorization_servers: ["http://localhost:4000"],
      scopes_supported: ["openid", "profile", "email", "offline_access"],
      bearer_methods_supported: ["header"],
    });
  });

  it("is not served on a self-hosted instance", async () => {
    mockEnv.APP_MODE = "self-hosted";

    expect((await discover()).status).toBe(404);
  });

  it("binds a grant for the edition's resource to no single workspace, like the account-wide endpoint", () => {
    expect(mcpWorkspaceIdFromResource("http://localhost:4000/api/v1/mcp/directory", "http://localhost:4000")).toBeNull();
  });
});
