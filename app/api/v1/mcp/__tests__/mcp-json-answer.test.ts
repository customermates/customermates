import { createMcpHandler } from "mcp-handler";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { withJsonAnswer } from "../mcp-json-answer";

const BOTH = "application/json, text/event-stream";
const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "text/event-stream",
  "Mcp-Session-Id": "session",
};
const event = (message: unknown) => `event: message\ndata: ${JSON.stringify(message)}\n\n`;
const result = { jsonrpc: "2.0", id: 1, result: { tools: [] } };

const handler = createMcpHandler(
  (server) => {
    server.registerTool("echo", { inputSchema: { text: z.string() } }, ({ text }) => ({
      content: [{ type: "text", text }],
    }));
  },
  {},
  { streamableHttpEndpoint: "/api/v1/mcp" },
);

function call(body: unknown, accept = BOTH) {
  return new Request("http://localhost:4105/api/v1/mcp", {
    method: "POST",
    headers: { accept, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rpc(method: string, params: Record<string, unknown> = {}) {
  return { jsonrpc: "2.0", id: 1, method, params };
}

const INITIALIZE = rpc("initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "json-answer-test", version: "1" },
});

describe("JSON answers of the MCP endpoint", () => {
  it.each([
    ["initialize", INITIALIZE, { protocolVersion: "2025-11-25" }],
    ["tools/list", rpc("tools/list"), { tools: [{ name: "echo" }] }],
    ["ping", rpc("ping"), {}],
  ])("answers %s with one JSON body and without the headers of a stream", async (_method, body, expected) => {
    expect((await handler(call(body))).headers.get("content-type")).toBe("text/event-stream");
    const response = await withJsonAnswer(call(body), handler);

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      "cache-control": "no-cache",
      "content-type": "application/json",
    });
    expect(await response.json()).toMatchObject({ jsonrpc: "2.0", id: 1, result: expected });
  });

  it.each([
    ["a tool call", rpc("tools/call", { name: "echo", arguments: { text: "hello" } })],
    ["a batch", [rpc("ping"), { ...rpc("tools/list"), id: 2 }]],
    ["a batch of one", [rpc("ping")]],
    ["an unknown method", rpc("server/discover")],
  ])("leaves %s a stream", async (_label, body) => {
    const response = await withJsonAnswer(call(body), handler);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(await response.text()).toBe(await (await handler(call(body))).text());
  });

  it("keeps the 202 of a notification and the refusal of a client that does not accept both types", async () => {
    const notified = await withJsonAnswer(call({ jsonrpc: "2.0", method: "notifications/initialized" }), handler);
    expect([notified.status, await notified.text()]).toEqual([202, ""]);

    const refused = await withJsonAnswer(call(rpc("ping"), "text/event-stream"), handler);
    expect(refused.status).toBe(406);
  });

  it.each([
    ["an error", event({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: "Internal error" } })],
    ["more than one message", event({ jsonrpc: "2.0", method: "notifications/message" }) + event(result)],
    ["no message", ": keepalive\n\n"],
    ["a message that is no JSON", "data: {\n\n"],
  ])("leaves a stream with %s as it is", async (_label, stream) => {
    const response = await withJsonAnswer(call(rpc("tools/list")), () =>
      Promise.resolve(new Response(stream, { headers: HEADERS })),
    );

    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(await response.text()).toBe(stream);
  });

  it("passes over keep-alive comments and keeps session and CORS headers", async () => {
    const response = await withJsonAnswer(call(rpc("tools/list")), () =>
      Promise.resolve(new Response(`: keepalive\n\n${event(result)}`, { headers: HEADERS })),
    );

    expect(await response.json()).toEqual(result);
    expect(response.headers.get("mcp-session-id")).toBe("session");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });
});
