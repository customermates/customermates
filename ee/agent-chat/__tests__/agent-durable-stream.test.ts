import { describe, expect, it } from "vitest";

import {
  AGENT_TRANSCRIPT_FORWARDED_EVENTS,
  AgentDurableStreamReader,
  agentToolOutcomeStatus,
} from "../agent-durable-stream";
import { unwrapToolOutput } from "../agent-tool-output";

function read(chunks: unknown[]) {
  const reader = new AgentDurableStreamReader();
  return chunks.map((chunk) => reader.read(chunk)).filter((event) => event !== null);
}

describe("agent durable stream reader", () => {
  it("turns a tool call into a running activity before the tool has executed", () => {
    expect(
      read([
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName: "query_crm_records",
          input: { typeId: "contact-type" },
        },
      ]),
    ).toEqual([
      {
        type: "activity",
        payload: {
          id: "call-1",
          activity: expect.objectContaining({
            kind: "records.read",
          }),
        },
      },
    ]);
  });

  it("never forwards raw tool output, which would put record data in the browser", () => {
    const events = read([
      {
        type: "tool-result",
        toolCallId: "call-1",
        toolName: "query_crm_records",
        output: { ok: true, result: "ada@example.com, +49 170 1234567" },
      },
    ]);

    expect(events).toEqual([
      {
        type: "activity_result",
        payload: { id: "call-1", isError: false, status: "done" },
      },
    ]);
    expect(JSON.stringify(events)).not.toContain("ada@example.com");
  });

  it.each([
    {
      ok: true,
      navigation: { kind: "saved-view", href: "/records/10000000-0000-4000-8000-000000000101?view=__all__" },
    },
    {
      type: "json",
      value: {
        ok: true,
        navigation: { kind: "saved-view", href: "/records/10000000-0000-4000-8000-000000000101?view=__all__" },
      },
    },
  ])("projects only a validated saved-view destination from hosted tool output", (output) => {
    expect(
      read([
        {
          type: "tool-result",
          toolCallId: "view-call",
          toolName: "manage_data_views",
          output,
        },
      ]),
    ).toEqual([
      {
        type: "activity_result",
        payload: {
          id: "view-call",
          isError: false,
          status: "done",
          viewHref: "/records/10000000-0000-4000-8000-000000000101?view=__all__",
        },
      },
    ]);
  });

  it("does not project an invalid or unrelated navigation value", () => {
    const events = read([
      {
        type: "tool-result",
        toolCallId: "external-view",
        toolName: "manage_data_views",
        output: { ok: true, navigation: { kind: "saved-view", href: "https://example.com" } },
      },
      {
        type: "tool-result",
        toolCallId: "other-tool",
        toolName: "mutate_crm_record",
        output: {
          ok: true,
          navigation: { kind: "saved-view", href: "/records/10000000-0000-4000-8000-000000000101?view=__all__" },
        },
      },
    ]);

    expect(events).toEqual([
      { type: "activity_result", payload: { id: "external-view", isError: false, status: "done" } },
      { type: "activity_result", payload: { id: "other-tool", isError: false, status: "done" } },
    ]);
  });

  it("never forwards model identifiers, usage or cost", () => {
    const events = read([
      {
        type: "model-call-end",
        usage: { inputTokens: 100 },
        providerMetadata: { gateway: { cost: "0.004" } },
      },
      { type: "model-call-response-metadata", modelId: "gpt-5.6-luna" },
      { type: "finish-step", usage: { outputTokens: 20 } },
      { type: "tool-input-delta", delta: '{"entity"' },
    ]);

    expect(events).toEqual([]);
  });

  it("derives enum-only progress without forwarding lifecycle metadata or reasoning", () => {
    const events = read([
      {
        type: "model-call-start",
        model: "private-model",
        warnings: ["private-warning"],
        payload: { secret: "secret" },
      },
      {
        type: "tool-input-start",
        id: "private-id",
        toolName: "private-tool",
        providerMetadata: { secret: "secret" },
      },
      { type: "reasoning-start", id: "private-reasoning" },
      { type: "reasoning-delta", text: "private-thought" },
      { type: "tool-input-delta", delta: "private-argument" },
      { type: "progress", payload: { phase: "private-untrusted-phase" } },
    ]);

    expect(events).toEqual([
      { type: "progress", payload: { phase: "working" } },
      { type: "progress", payload: { phase: "preparing_action" } },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/private|secret/);
  });

  it("forwards only sanitized lifecycle markers needed to recover a retried stream step", () => {
    const events = read([
      { type: "reset-step", providerMetadata: { secret: "hidden" } },
      { type: "start-step", usage: { outputTokens: 20 } },
      { type: "finish-step", providerMetadata: { secret: "hidden" } },
    ]);

    expect(events).toEqual([
      { type: "stream_step_reset", payload: {} },
      { type: "stream_step_start", payload: {} },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/hidden|outputTokens/u);
  });

  it("reports a structured tool failure as an error the user can see", () => {
    expect(
      read([
        {
          type: "tool-result",
          toolCallId: "call-1",
          output: { ok: false, result: "not allowed" },
        },
      ]),
    ).toEqual([
      {
        type: "activity_result",
        payload: { id: "call-1", isError: true, status: "error" },
      },
    ]);
  });

  it("reports a declined tool as cancelled rather than an error", () => {
    expect(
      read([
        {
          type: "tool-result",
          toolCallId: "call-1",
          output: {
            agentToolStatus: "cancelled",
            reason: "rejected",
            message: "declined",
          },
        },
      ]),
    ).toEqual([
      {
        type: "activity_result",
        payload: { id: "call-1", isError: false, status: "cancelled" },
      },
    ]);
    expect(read([{ type: "tool-output-denied", toolCallId: "call-2" }])).toEqual([
      {
        type: "activity_result",
        payload: { id: "call-2", isError: false, status: "cancelled" },
      },
    ]);
  });

  it("unwraps a tool output that arrives in the provider's json envelope", () => {
    expect(
      read([
        {
          type: "tool-result",
          toolCallId: "call-1",
          output: { type: "json", value: { ok: false } },
        },
      ]),
    ).toEqual([
      {
        type: "activity_result",
        payload: { id: "call-1", isError: true, status: "error" },
      },
    ]);
  });

  it("passes through the workflow events the client cannot derive itself", () => {
    expect(
      read([
        {
          type: "approval_request",
          payload: {
            requestId: "turn:call-1",
            activity: { kind: "records.delete" },
          },
        },
        {
          type: "approval_resolved",
          payload: { requestId: "turn:call-1", decision: "approve" },
        },
        { type: "activity_superseded", payload: { id: "call-0" } },
        {
          type: "ui_command",
          payload: { commandId: "call-9", name: "navigate", input: {} },
        },
        { type: "stream_checkpoint", payload: {} },
        { type: "delta", payload: { text: "Stopped early." } },
        {
          type: "activity_result",
          payload: { id: "call-9", isError: false, status: "done" },
        },
        { type: "turn_done", payload: { terminalCode: "completed" } },
        { type: "activity", payload: { id: "call-9" } },
      ]).map((event) => event?.type),
    ).toEqual([
      "approval_request",
      "approval_resolved",
      "activity_superseded",
      "ui_command",
      "stream_checkpoint",
      "delta",
      "activity_result",
      "turn_done",
    ]);
  });

  it("never lets the transcript forward an activity the client already derives, which would double it", () => {
    expect(AGENT_TRANSCRIPT_FORWARDED_EVENTS).not.toContain("activity");
    expect(AGENT_TRANSCRIPT_FORWARDED_EVENTS).not.toContain("activity_result");
  });

  it("streams assistant text as deltas once the text segment ends", () => {
    expect(read([{ type: "text-start" }, { type: "text-delta", text: "Hello" }, { type: "text-end" }])).toEqual([
      { type: "delta", payload: { text: "Hello" } },
    ]);
  });

  it("applies the reply sanitiser to the live text, so the browser never receives what the saved reply hides", () => {
    const uuid = "0b9f2c4e-6a1d-4e7b-9c3f-5d8a7e6b4c21";
    const streamed = read([
      { type: "text-start" },
      { type: "text-delta", text: "The record id is " },
      { type: "text-delta", text: `${uuid}. ` },
      { type: "text-delta", text: "<page_context>secret route</page_context>Use Authorization: Bearer " },
      { type: "text-delta", text: "sk-live-0123456789abcdef0123456789abcdef now." },
      { type: "text-end" },
    ])
      .filter((event) => event.type === "delta")
      .map((event) => (event.payload as { text: string }).text)
      .join("");

    expect(streamed).toContain("The record id is");
    expect(streamed).not.toContain(uuid);
    expect(streamed).not.toContain("page_context");
    expect(streamed).not.toContain("secret route");
    expect(streamed).not.toContain("sk-live-0123456789abcdef0123456789abcdef");
  });

  it("matches the saved reply for the same text", async () => {
    const { sanitizeAgentVisibleText } = await import("../agent-output-safety");
    const text = "Open [the list](https://example.com/list) and ask 0b9f2c4e-6a1d-4e7b-9c3f-5d8a7e6b4c21 again.";
    const streamed = read([
      { type: "text-start" },
      ...(text.match(/.{1,7}/gsu) ?? []).map((piece) => ({ type: "text-delta", text: piece })),
      { type: "text-end" },
    ])
      .filter((event) => event.type === "delta")
      .map((event) => (event.payload as { text: string }).text)
      .join("");

    expect(streamed).toBe(sanitizeAgentVisibleText(text));
  });

  it("starts a retried step with a fresh sanitiser", () => {
    const events = read([
      { type: "text-delta", text: "First try <page_context>" },
      { type: "reset-step" },
      { type: "text-delta", text: "Second try." },
      { type: "text-end" },
    ]);

    expect(events.at(-1)).toEqual({ type: "delta", payload: { text: "Second try." } });
  });

  it("shares one outcome rule with the persisted transcript", () => {
    expect(agentToolOutcomeStatus({ ok: true })).toEqual({
      status: "done",
      failed: false,
    });
    expect(agentToolOutcomeStatus({ ok: false })).toEqual({
      status: "error",
      failed: true,
    });
    expect(
      agentToolOutcomeStatus({
        agentToolStatus: "cancelled",
        reason: "timeout",
        message: "x",
      }),
    ).toEqual({
      status: "cancelled",
      failed: false,
    });
    expect(
      agentToolOutcomeStatus({
        type: "error-json",
        value: { message: "provider failed" },
      }),
    ).toEqual({
      status: "error",
      failed: true,
    });
    expect(agentToolOutcomeStatus({ type: "error-text", value: "provider failed" })).toEqual({
      status: "error",
      failed: true,
    });
    expect(agentToolOutcomeStatus({ type: "execution-denied", reason: "policy" })).toEqual({
      status: "cancelled",
      failed: false,
    });
    expect(
      agentToolOutcomeStatus({
        type: "json",
        value: {
          agentToolStatus: "cancelled",
          reason: "timeout",
          message: "Approval expired",
        },
      }),
    ).toEqual({ status: "cancelled", failed: false });
    expect(
      agentToolOutcomeStatus({
        type: "json",
        value: { ok: true, sources: [] },
      }),
    ).toEqual({
      status: "done",
      failed: false,
    });
  });
});

describe("runtime-rejected tool calls", () => {
  it("classifies an AI SDK error envelope as a failure instead of a silent success", () => {
    for (const type of ["error-text", "error-json"]) {
      const outcome = agentToolOutcomeStatus({
        type,
        value: "Validation error: page must be a number",
      });
      expect(outcome, type).toEqual({ status: "error", failed: true });
    }
  });

  it("keeps the error envelope intact through the shared unwrap", () => {
    const envelope = { type: "error-text", value: "rejected" };
    expect(unwrapToolOutput(envelope)).toBe(envelope);
    expect(unwrapToolOutput({ type: "json", value: { ok: true } })).toEqual({
      ok: true,
    });
  });

  it("still classifies an ok:false result as a failure after unwrapping", () => {
    expect(
      agentToolOutcomeStatus({
        type: "json",
        value: { ok: false, result: "denied" },
      }),
    ).toEqual({
      status: "error",
      failed: true,
    });
    expect(
      agentToolOutcomeStatus({
        type: "json",
        value: { ok: true, result: "done" },
      }),
    ).toEqual({
      status: "done",
      failed: false,
    });
  });

  it("reports a rejected call to the client as an error", () => {
    const reader = new AgentDurableStreamReader();
    const event = reader.read({
      type: "tool-result",
      toolCallId: "call-1",
      output: { type: "error-text", value: "Validation error" },
    });
    expect(event).toEqual({
      type: "activity_result",
      payload: { id: "call-1", isError: true, status: "error" },
    });
  });
});
