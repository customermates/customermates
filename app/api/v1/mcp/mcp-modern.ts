import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  PROTOCOL_VERSION_META_KEY,
  SERVER_INFO_META_KEY,
  type CacheHint,
} from "@modelcontextprotocol/server";

import * as ErrorReporter from "@/core/observability/server";
import { redactUnexpectedError } from "@/core/errors/redact-unexpected-error";
import { MINUTE_MS } from "@/core/utils/date";
import { MCP_SERVER_INFO } from "@/features/mcp-tools/server-metadata";

const MODERN_PROTOCOL_VERSION = "2026-07-28";

const REVISION_DATE = /^\d{4}-\d{2}-\d{2}$/;

const LIST_CACHE_HINT: CacheHint = { ttlMs: 5 * MINUTE_MS, cacheScope: "private" };

const CACHE_HINTS = {
  "server/discover": LIST_CACHE_HINT,
  "tools/list": LIST_CACHE_HINT,
  "prompts/list": LIST_CACHE_HINT,
  "resources/list": LIST_CACHE_HINT,
  "resources/templates/list": LIST_CACHE_HINT,
};

const FIXED_LIST = { listChanged: false };

function property(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

function claimsRevision(message: unknown): boolean {
  return property(property(property(message, "params"), "_meta"), PROTOCOL_VERSION_META_KEY) !== undefined;
}

function headerNamesModernRevision(request: Request): boolean {
  const version = request.headers.get("mcp-protocol-version")?.trim() ?? "";
  return REVISION_DATE.test(version) && version >= MODERN_PROTOCOL_VERSION;
}

export async function isModernMcpRequest(request: Request, body: unknown): Promise<boolean> {
  if (request.method !== "POST") return false;
  const claimed = (Array.isArray(body) ? body : [body]).some(claimsRevision);
  if (!claimed && (!headerNamesModernRevision(request) || property(body, "method") === "initialize")) return false;
  return !(await isLegacyRequest(request, body));
}

export function modernMcpResult(result: Record<string, unknown>) {
  return {
    ...result,
    resultType: "complete",
    _meta: { ...(result._meta as object | undefined), [SERVER_INFO_META_KEY]: MCP_SERVER_INFO },
  };
}

function modernMcpServer(instructions: string, register: (server: McpServer) => void): McpServer {
  const server = new McpServer(MCP_SERVER_INFO, { instructions, cacheHints: CACHE_HINTS });
  register(server);
  const { tools, prompts, resources } = server.server.getCapabilities();
  server.server.registerCapabilities({
    ...(tools ? { tools: FIXED_LIST } : {}),
    ...(prompts ? { prompts: FIXED_LIST } : {}),
    ...(resources ? { resources: FIXED_LIST } : {}),
  });
  return server;
}

export async function serveModernMcp(
  request: Request,
  body: unknown,
  instructions: string,
  register: (server: McpServer) => void,
): Promise<Response> {
  let failure: Error | undefined;
  const handler = createMcpHandler(() => modernMcpServer(instructions, register), {
    legacy: "reject",
    onerror: (error) => {
      failure ??= error;
    },
  });
  const response = await handler.fetch(request, { parsedBody: body });
  if (response.status === 500)
    ErrorReporter.captureException(redactUnexpectedError(failure, "The MCP request could not be served."));
  return response;
}
