import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { mcpHead } from "../mcp-head";

const ROUTES = ["app/api/v1/mcp/route.ts", "app/api/v1/mcp/w/[workspaceId]/route.ts"];

describe("HEAD on the MCP endpoint", () => {
  it("answers at once with 405 and the methods the endpoint serves, without opening a stream", async () => {
    const response = mcpHead();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST, DELETE");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.text()).toBe("");
  });

  it.each(ROUTES)("is exported as HEAD by %s, so Next does not answer HEAD with the GET stream", (route) => {
    const source = readFileSync(join(process.cwd(), route), "utf8");

    expect(source).toMatch(/mcpHead as HEAD/u);
  });
});
