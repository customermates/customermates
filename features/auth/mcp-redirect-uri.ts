export const MCP_CLIENT_REGISTRATION_PATH = "/mcp/register";
export const MCP_REDIRECT_URI_MAX_LENGTH = 2048;
export const MCP_REDIRECT_URIS_MAX_COUNT = 10;
export const MCP_CLIENT_METADATA_MAX_BYTES = 16 * 1024;

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

const DESKTOP_CLIENT_SCHEMES_WITHOUT_REVERSE_DOMAIN = new Set(["cursor"]);

const WHITESPACE_CONTROL_OR_LIST_SEPARATOR = /[\p{Cc}\s,]/u;

export type McpClientRegistrationRefusal = {
  error: "invalid_redirect_uri" | "invalid_client_metadata";
  error_description: string;
};

function isAppOwnScheme(scheme: string): boolean {
  return scheme.includes(".") || DESKTOP_CLIENT_SCHEMES_WITHOUT_REVERSE_DOMAIN.has(scheme);
}

export function mcpRedirectUriProblem(uri: string): string | null {
  if (uri.length > MCP_REDIRECT_URI_MAX_LENGTH)
    return `A redirect URI may be at most ${MCP_REDIRECT_URI_MAX_LENGTH} characters long`;
  if (WHITESPACE_CONTROL_OR_LIST_SEPARATOR.test(uri))
    return "A redirect URI may not contain whitespace, control characters or commas";
  if (!URL.canParse(uri)) return "A redirect URI must be an absolute URL";

  const url = new URL(uri);
  if (uri.includes("#")) return "A redirect URI may not contain a fragment";
  if (url.username || url.password) return "A redirect URI may not contain user credentials";

  const scheme = url.protocol.slice(0, -1);
  if (scheme === "https") return url.hostname ? null : "An https redirect URI needs a host";
  if (scheme === "http") {
    return LOOPBACK_HOSTNAMES.has(url.hostname)
      ? null
      : "A plain http redirect URI is only accepted for localhost, 127.0.0.1 or [::1]; use https";
  }
  if (isAppOwnScheme(scheme)) return null;

  return "A redirect URI must use https, http on a loopback address, or the app's own reverse-domain scheme";
}

export function isUsableMcpRedirectUri(uri: string): boolean {
  return mcpRedirectUriProblem(uri) === null;
}

function refusal(description: string): McpClientRegistrationRefusal {
  return { error: "invalid_redirect_uri", error_description: description };
}

function redirectUrisRefusal(uris: unknown): McpClientRegistrationRefusal | null {
  if (uris === undefined) return null;
  if (!Array.isArray(uris)) return refusal("redirect_uris must be a list of URIs");
  if (uris.length > MCP_REDIRECT_URIS_MAX_COUNT)
    return refusal(`A client may register at most ${MCP_REDIRECT_URIS_MAX_COUNT} redirect URIs`);

  for (const uri of uris) {
    if (typeof uri !== "string") return refusal("Every redirect URI must be a string");
    const problem = mcpRedirectUriProblem(uri);
    if (problem) return refusal(problem);
  }

  return null;
}

export function mcpClientRegistrationRefusal(body: unknown): McpClientRegistrationRefusal | null {
  if (!body || typeof body !== "object") return null;

  const refused = redirectUrisRefusal((body as Record<string, unknown>).redirect_uris);
  if (refused) return refused;
  if (Buffer.byteLength(JSON.stringify(body)) <= MCP_CLIENT_METADATA_MAX_BYTES) return null;
  return {
    error: "invalid_client_metadata",
    error_description: `The client metadata may be at most ${MCP_CLIENT_METADATA_MAX_BYTES} bytes long`,
  };
}
