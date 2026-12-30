export const MODERN_MCP_REVISION = "2026-07-28";

export const MODERN_MCP_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_MCP_REVISION,
  "io.modelcontextprotocol/clientInfo": { name: "modern-transport-test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

type McpRoute = (request: Request, workspaceId?: string) => Promise<Response>;

type McpReply = {
  id?: unknown;
  result?: Record<string, unknown> & {
    tools?: Array<Record<string, unknown> & { name: string }>;
    content?: Array<{ text: string }>;
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string; data?: Record<string, unknown> };
  message?: string;
};

export type ModernMcpOptions = {
  credential?: Record<string, string>;
  headers?: Record<string, string | undefined>;
  meta?: Record<string, unknown> | null;
  workspaceId?: string;
  id?: number | string | null;
};

export function modernMcpHeaders(method: string, params: Record<string, unknown>, options: ModernMcpOptions) {
  const name = params.name ?? params.uri;
  const headers = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    "mcp-protocol-version": MODERN_MCP_REVISION,
    "mcp-method": method,
    ...(typeof name === "string" ? { "mcp-name": name } : {}),
    ...(options.credential ?? { "x-api-key": "test" }),
    ...options.headers,
  };
  return Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== undefined);
}

export async function sendMcp(
  handler: McpRoute,
  body: unknown,
  headers: Array<[string, string]>,
  workspaceId?: string,
) {
  const path = workspaceId ? `/api/v1/mcp/w/${workspaceId}` : "/api/v1/mcp";
  const response = await handler(
    new Request(`http://localhost:4105${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
    workspaceId,
  );
  const text = await response.text();
  const reply = response.headers.get("content-type")?.includes("application/json")
    ? (JSON.parse(text) as McpReply)
    : {};
  return { status: response.status, headers: response.headers, reply, text };
}

export function modernMcp(
  handler: McpRoute,
  method: string,
  params: Record<string, unknown> = {},
  options: ModernMcpOptions = {},
) {
  const id = options.id === undefined ? 1 : options.id;
  const meta = options.meta === undefined ? MODERN_MCP_META : options.meta;
  const body = {
    jsonrpc: "2.0",
    ...(id === null ? {} : { id }),
    method,
    params: { ...params, ...(meta ? { _meta: meta } : {}) },
  };
  return sendMcp(handler, body, modernMcpHeaders(method, params, options), options.workspaceId);
}
