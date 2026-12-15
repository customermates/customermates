import { describe, expect, it, vi } from "vitest";

import { WORKFLOW_QUEUE_KEY_HEADER, guardWorkflowQueue, workflowQueueKey } from "../workflow-queue-guard";

const SECRET = "3f9c1e7a5b2d4860a1c3e5f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b";
const KEY = workflowQueueKey(SECRET);

function world() {
  const delivered = vi.fn((_: Request) => Promise.resolve(Response.json({ ok: true })));
  const inner = {
    specVersion: 3,
    start: vi.fn(() => Promise.resolve()),
    queue: vi.fn((_name: string, _message: unknown, _options?: { headers?: Record<string, string> }) =>
      Promise.resolve({ messageId: "msg_1" }),
    ),
    createQueueHandler: vi.fn((_prefix: string, _handler: unknown) => delivered),
  };
  return { inner, delivered, guarded: guardWorkflowQueue(inner, KEY) };
}

function delivery(headers: Record<string, string> = {}) {
  return new Request("http://localhost:4000/.well-known/workflow/v1/flow", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-vqs-queue-name": "__wkf_workflow_purge-company-files",
      "x-vqs-message-id": "msg_01JXXXXXXXXXXXXXXXXXXXXXXX",
      "x-vqs-message-attempt": "1",
      ...headers,
    },
    body: JSON.stringify({
      runId: "wrun_forged",
      runInput: { input: {}, deploymentId: "postgres", workflowName: "purge-company-files", specVersion: 3 },
    }),
  });
}

describe("workflow queue guard", () => {
  it("answers 404 to a queue message without the key and never hands it to the workflow runtime", async () => {
    const { guarded, delivered } = world();
    const handler = guarded.createQueueHandler("__wkf_workflow_", () => Promise.resolve());

    const response = await handler(delivery());

    expect(response.status).toBe(404);
    expect(delivered).not.toHaveBeenCalled();
  });

  it.each(["", "wrong", `${KEY}0`, KEY.slice(0, -1), KEY.toUpperCase()])(
    "refuses the presented key %j",
    async (presented) => {
      const { guarded, delivered } = world();
      const handler = guarded.createQueueHandler("__wkf_workflow_", () => Promise.resolve());

      expect((await handler(delivery({ [WORKFLOW_QUEUE_KEY_HEADER]: presented }))).status).toBe(404);
      expect(delivered).not.toHaveBeenCalled();
    },
  );

  it("delivers a message that carries the key", async () => {
    const { guarded, delivered } = world();
    const handler = guarded.createQueueHandler("__wkf_workflow_", () => Promise.resolve());

    const response = await handler(delivery({ [WORKFLOW_QUEUE_KEY_HEADER]: KEY }));

    expect(response.status).toBe(200);
    expect(delivered).toHaveBeenCalledOnce();
  });

  it("puts the key on every message the application enqueues and keeps the caller's own headers and options", async () => {
    const { guarded, inner } = world();

    await guarded.queue("__wkf_workflow_x", { runId: "wrun_1" }, { headers: { traceparent: "00-abc" } });
    await guarded.queue("__wkf_workflow_x", { runId: "wrun_2" });

    expect(inner.queue.mock.calls[0]?.[2]).toEqual({
      headers: { traceparent: "00-abc", [WORKFLOW_QUEUE_KEY_HEADER]: KEY },
    });
    expect(inner.queue.mock.calls[1]?.[2]).toEqual({ headers: { [WORKFLOW_QUEUE_KEY_HEADER]: KEY } });
  });

  it("keeps the rest of the world reachable", async () => {
    const { guarded, inner } = world();

    await guarded.start();

    expect(guarded.specVersion).toBe(3);
    expect(inner.start).toHaveBeenCalledOnce();
  });

  it("derives a key that is not the signing secret and differs per secret", () => {
    expect(KEY).toMatch(/^[0-9a-f]{64}$/u);
    expect(KEY).not.toContain(SECRET.slice(0, 16));
    expect(workflowQueueKey(`${SECRET}x`)).not.toBe(KEY);
    expect(() => workflowQueueKey(" ")).toThrow("BETTER_AUTH_SECRET");
  });
});
