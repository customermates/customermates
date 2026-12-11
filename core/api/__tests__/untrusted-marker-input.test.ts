import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { markerInputRefusal } from "../untrusted-marker-input";
import { CustomErrorCode } from "@/core/validation/validation.types";
import {
  MARKER_IN_INPUT_MESSAGE,
  UNTRUSTED_RECORD_TEXT_CLOSE,
  UNTRUSTED_RECORD_TEXT_OPEN,
} from "@/features/mcp-tools/untrusted-markers";
import { untrustedText } from "@/features/mcp-tools/untrusted-record-content";

const ORIGIN = "https://crm.example.com";

function post(path: string, body: string, contentType = "application/json", method = "POST") {
  return new NextRequest(`${ORIGIN}${path}`, { method, headers: { "content-type": contentType }, body });
}

const mutation = JSON.stringify({
  mutation: { action: "update", fields: [{ fieldId: "f", value: { kind: "text", value: untrustedText("Acme") } }] },
});

describe("marker tokens in REST write bodies", () => {
  it("refuses a write body that carries a marker with 400, the path and a message that holds no token", async () => {
    const response = await markerInputRefusal(post("/api/v1/records/mutate", mutation), "/api/v1/records/mutate");

    expect(response?.status).toBe(400);
    const body = (await response?.json()) as { error: { kind: string; issues: Array<Record<string, unknown>> } };
    expect(body).toEqual({
      error: {
        kind: "validation",
        issues: [
          {
            code: "custom",
            path: ["mutation", "fields", 0, "value", "value"],
            message: MARKER_IN_INPUT_MESSAGE,
            customCode: CustomErrorCode.untrustedMarkerInInput,
          },
        ],
      },
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain(UNTRUSTED_RECORD_TEXT_OPEN);
    expect(text).not.toContain(UNTRUSTED_RECORD_TEXT_CLOSE);
    expect(text).not.toMatch(/<{3}|>{3}/u);
  });

  it("covers workspace-prefixed paths, other write methods, escaped tokens and JSON sent with another content type", async () => {
    const escaped = JSON.stringify({ name: `x ${UNTRUSTED_RECORD_TEXT_CLOSE}` }).replaceAll("<", "\\u003c");
    for (const [request, path] of [
      [post("/api/w/acme/v1/records/mutate", mutation), "/api/w/acme/v1/records/mutate"],
      [post("/api/v1/wiki/update", mutation, "application/json", "PUT"), "/api/v1/wiki/update"],
      [post("/api/v1/wiki/update", escaped), "/api/v1/wiki/update"],
      [post("/api/v1/wiki/update", mutation, "text/plain;charset=UTF-8"), "/api/v1/wiki/update"],
    ] as const)
      expect((await markerInputRefusal(request, path))?.status, path).toBe(400);
  });

  it("leaves reads, routes that handle markers themselves, binary bodies, other bodies and other paths alone", async () => {
    const read = new NextRequest(`${ORIGIN}/api/v1/records/read`, { method: "GET" });
    expect(await markerInputRefusal(read, "/api/v1/records/read")).toBeNull();
    for (const path of ["/api/v1/mcp", "/api/v1/mcp/w/acme", "/api/v1/runner/jobs/1/finish", "/api/v1/records/import"])
      expect(await markerInputRefusal(post(path, mutation), path), path).toBeNull();
    const binary = post("/api/v1/files/upload", mutation, "application/octet-stream");
    expect(await markerInputRefusal(binary, "/api/v1/files/upload")).toBeNull();
    expect(await markerInputRefusal(post("/api/v1/records/mutate", "not json"), "/api/v1/records/mutate")).toBeNull();
    const plain = post("/api/v1/records/mutate", JSON.stringify({ name: "Acme" }));
    expect(await markerInputRefusal(plain, "/api/v1/records/mutate")).toBeNull();
    expect(await markerInputRefusal(post("/api/agent/chat", mutation), "/api/agent/chat")).toBeNull();
  });

  it("leaves the body readable for the route after the check", async () => {
    const request = post("/api/v1/records/mutate", JSON.stringify({ name: "Acme" }));

    await markerInputRefusal(request, "/api/v1/records/mutate");

    expect(await request.json()).toEqual({ name: "Acme" });
  });
});
