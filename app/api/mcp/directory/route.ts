import { env } from "@/env";
import { MCP_DIRECTORY_ENDPOINT_PATH } from "@/features/auth/mcp-resource";
import { atEndpoint } from "@/app/api/v1/mcp/mcp-route-utils";

import { directoryMcpRoute } from "./directory-route";

export const maxDuration = 60;

function notOffered() {
  return new Response(JSON.stringify({ error: "not_found", message: "No MCP endpoint exists at this address." }), {
    status: 404,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

async function handler(request: Request) {
  if (env.APP_MODE === "self-hosted") return notOffered();
  return directoryMcpRoute(await atEndpoint(request, MCP_DIRECTORY_ENDPOINT_PATH));
}

export { handler as GET, handler as POST, handler as DELETE };
