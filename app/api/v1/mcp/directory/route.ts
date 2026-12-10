import { env } from "@/env";

import { directoryMcpRoute } from "./directory-route";

export const maxDuration = 60;

function notOffered() {
  return new Response(JSON.stringify({ error: "not_found", message: "No MCP endpoint exists at this address." }), {
    status: 404,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

const handler = (request: Request) => (env.APP_MODE === "self-hosted" ? notOffered() : directoryMcpRoute(request));

export { handler as GET, handler as POST, handler as DELETE };
