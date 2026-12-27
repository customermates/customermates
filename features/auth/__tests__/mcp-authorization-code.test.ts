import { describe, expect, it } from "vitest";

import {
  approveMcpAuthorizationCodeValue,
  authorizationCodeFromTokenRequest,
  consentCodeFromAuthorizeRedirect,
  isApprovedMcpAuthorizationCodeValue,
  mcpAuthorizationCodeOwnerField,
  mcpResourceWorkspaceOf,
  parseMcpCodeBinding,
  resourceFromTokenRequest,
  withMcpResourceWorkspace,
} from "@/features/auth/mcp-authorization-code";

describe("MCP authorization code approval", () => {
  it("accepts only a value that passed the consent decision", () => {
    const pending = { userId: "user", requireConsent: true };

    expect(isApprovedMcpAuthorizationCodeValue(JSON.stringify(approveMcpAuthorizationCodeValue(pending)))).toBe(true);
    expect(isApprovedMcpAuthorizationCodeValue(JSON.stringify(pending))).toBe(false);
    expect(isApprovedMcpAuthorizationCodeValue(JSON.stringify({ ...pending, requireConsent: false }))).toBe(false);
    expect(
      isApprovedMcpAuthorizationCodeValue(
        JSON.stringify({ ...approveMcpAuthorizationCodeValue(pending), requireConsent: true }),
      ),
    ).toBe(false);
    expect(isApprovedMcpAuthorizationCodeValue("not json")).toBe(false);
    expect(isApprovedMcpAuthorizationCodeValue(null)).toBe(false);
    expect(isApprovedMcpAuthorizationCodeValue(undefined)).toBe(false);
  });

  it("reads the code only from authorization-code grants", () => {
    const form = new FormData();
    form.set("grant_type", "authorization_code");
    form.set("code", "form-code");

    expect(authorizationCodeFromTokenRequest({ grant_type: "authorization_code", code: "json-code" })).toBe(
      "json-code",
    );
    expect(authorizationCodeFromTokenRequest(form)).toBe("form-code");
    expect(authorizationCodeFromTokenRequest({ grant_type: "authorization_code" })).toBe("");
    expect(authorizationCodeFromTokenRequest({ grant_type: "refresh_token", refresh_token: "r" })).toBeNull();
    expect(authorizationCodeFromTokenRequest(undefined)).toBeNull();
    expect(authorizationCodeFromTokenRequest("grant_type=authorization_code")).toBeNull();
  });

  it("carries the workspace of a per-workspace resource through the approval", () => {
    const pending = { userId: "user", requireConsent: true };
    const bound = withMcpResourceWorkspace(pending, "workspace-b");

    expect(mcpResourceWorkspaceOf(bound)).toBe("workspace-b");
    expect(mcpResourceWorkspaceOf(approveMcpAuthorizationCodeValue(bound))).toBe("workspace-b");
    expect(isApprovedMcpAuthorizationCodeValue(JSON.stringify(approveMcpAuthorizationCodeValue(bound)))).toBe(true);
    expect(mcpResourceWorkspaceOf(pending)).toBeNull();
    expect(mcpResourceWorkspaceOf({ customermatesResourceWorkspaceId: "" })).toBeNull();
    expect(mcpResourceWorkspaceOf({ customermatesResourceWorkspaceId: 42 })).toBeNull();
  });

  it("names the login a stored code belongs to, before and after the approval", () => {
    const pending = { clientId: "client", userId: "user", requireConsent: true };

    for (const value of [
      pending,
      withMcpResourceWorkspace(pending, "workspace-b"),
      approveMcpAuthorizationCodeValue(pending),
    ])
      expect(JSON.stringify(value)).toContain(mcpAuthorizationCodeOwnerField("user"));
    expect(JSON.stringify(pending)).not.toContain(mcpAuthorizationCodeOwnerField("use"));
  });

  it("reads the consent code only from a redirect to the consent page", () => {
    const base = "https://crm.example.com";

    expect(consentCodeFromAuthorizeRedirect("/auth/mcp-consent?consent_code=abc&client_id=c&scope=openid", base)).toBe(
      "abc",
    );
    expect(consentCodeFromAuthorizeRedirect(`${base}/auth/mcp-consent?consent_code=abc`, base)).toBe("abc");
    expect(consentCodeFromAuthorizeRedirect("/auth/signin?consent_code=abc", base)).toBeNull();
    expect(consentCodeFromAuthorizeRedirect("https://client.example/callback?code=abc", base)).toBeNull();
    expect(consentCodeFromAuthorizeRedirect("/auth/mcp-consent", base)).toBeNull();
    expect(consentCodeFromAuthorizeRedirect(null, base)).toBeNull();
    expect(consentCodeFromAuthorizeRedirect(undefined, base)).toBeNull();
  });

  it("reads the resource indicator of a token request from form and JSON bodies", () => {
    const form = new FormData();
    form.set("grant_type", "refresh_token");
    form.set("resource", "https://crm.example.com/api/v1/mcp/w/abc");

    expect(resourceFromTokenRequest(form)).toBe("https://crm.example.com/api/v1/mcp/w/abc");
    expect(resourceFromTokenRequest({ grant_type: "authorization_code", resource: "r" })).toBe("r");
    expect(resourceFromTokenRequest({ grant_type: "authorization_code" })).toBeUndefined();
    expect(resourceFromTokenRequest(undefined)).toBeUndefined();
  });

  it("reads the workspace binding of an approved code and never widens a code bound the old way", () => {
    const companyId = "6f1c2b9e-4d3a-4b8c-9e7f-0a1b2c3d4e5f";

    expect(parseMcpCodeBinding(JSON.stringify({ companyId: null, accountWide: true }))).toEqual({
      companyId: null,
      accountWide: true,
      visitorSessionId: null,
    });
    expect(parseMcpCodeBinding(JSON.stringify({ companyId, accountWide: false }))).toEqual({
      companyId,
      accountWide: false,
      visitorSessionId: null,
    });
    expect(parseMcpCodeBinding(companyId)).toEqual({ companyId, accountWide: false, visitorSessionId: null });
    expect(parseMcpCodeBinding("")).toEqual({ companyId: null, accountWide: false, visitorSessionId: null });
    expect(parseMcpCodeBinding(JSON.stringify({ accountWide: "yes" }))).toEqual({
      companyId: null,
      accountWide: false,
      visitorSessionId: null,
    });
  });

  it("carries the demo visitor's browser session from the consent to the issued token", () => {
    expect(
      parseMcpCodeBinding(JSON.stringify({ companyId: null, accountWide: true, visitorSessionId: "session-a" })),
    ).toEqual({ companyId: null, accountWide: true, visitorSessionId: "session-a" });
    expect(parseMcpCodeBinding(JSON.stringify({ companyId: "c", accountWide: false, visitorSessionId: 7 }))).toEqual({
      companyId: "c",
      accountWide: false,
      visitorSessionId: null,
    });
  });
});
