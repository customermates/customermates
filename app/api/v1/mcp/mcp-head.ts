export const MCP_ALLOWED_METHODS = "GET, POST, DELETE";

export function mcpHead() {
  return new Response(null, {
    status: 405,
    headers: { Allow: MCP_ALLOWED_METHODS, "Access-Control-Allow-Origin": "*" },
  });
}
