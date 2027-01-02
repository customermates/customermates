import { WorkflowAgent } from "@ai-sdk/workflow";
import { isStepCount, jsonSchema, tool } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { toAgentContinuationStep } from "@/ee/agent-chat/agent-run-limits";

type MockStreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type MockStreamPart = MockStreamResult extends { stream: ReadableStream<infer Part> } ? Part : never;

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 4, reasoning: 6 },
};

const signed = { anthropic: { signature: "fixture-signature" } };

function round(parts: MockStreamPart[], reason: "stop" | "tool-calls") {
  return {
    stream: convertArrayToReadableStream<MockStreamPart>([
      { type: "stream-start", warnings: [] },
      ...parts,
      { type: "finish", finishReason: { unified: reason, raw: reason }, usage },
    ]),
  };
}

function partTypes(messages: readonly { content: unknown }[]) {
  return messages.flatMap((message) =>
    Array.isArray(message.content) ? message.content.map((part: { type: string }) => part.type) : [],
  );
}

describe("WorkflowAgent thinking between the rounds of a turn", () => {
  it("sends the round before back as its tool call and result, never as its thinking", async () => {
    const rounds = [
      round(
        [
          { type: "reasoning-start", id: "thinking-1", providerMetadata: signed },
          { type: "reasoning-delta", id: "thinking-1", delta: "fixture thought" },
          { type: "reasoning-end", id: "thinking-1", providerMetadata: signed },
          { type: "tool-call", toolCallId: "call-1", toolName: "lookup", input: "{}" },
        ],
        "tool-calls",
      ),
      round(
        [
          { type: "text-start", id: "text-1" },
          { type: "text-delta", id: "text-1", delta: "Done." },
          { type: "text-end", id: "text-1" },
        ],
        "stop",
      ),
    ];
    const model = new MockLanguageModelV4({
      provider: "gateway",
      modelId: "public-test-model",
      doStream: () => {
        const next = rounds.shift();
        return next ? Promise.resolve(next) : Promise.reject(new Error("The fixture has two rounds"));
      },
    });
    const agent = new WorkflowAgent({
      model,
      maxRetries: 0,
      stopWhen: isStepCount(2),
      tools: {
        lookup: tool({
          inputSchema: jsonSchema({ type: "object", properties: {}, additionalProperties: false }),
          execute: () => Promise.resolve({ found: true }),
        }),
      },
    });

    const result = await agent.stream({ prompt: "Public thinking fixture" });

    expect(model.doStreamCalls).toHaveLength(2);
    expect(result.steps[0].reasoningText).toBe("fixture thought");
    const secondRequest = model.doStreamCalls[1].prompt;
    expect(partTypes(secondRequest)).toEqual(expect.arrayContaining(["tool-call", "tool-result"]));
    expect(partTypes(secondRequest)).not.toContain("reasoning");
    expect(JSON.stringify(secondRequest)).not.toMatch(/fixture thought|fixture-signature/);

    const carried = toAgentContinuationStep(result.steps[0], [
      { toolCallId: "call-1", toolName: "lookup", output: { found: true } },
    ]);
    expect(partTypes(carried.response.messages)).toEqual(["tool-call", "tool-result"]);
    expect(JSON.stringify(carried.response.messages)).not.toMatch(/fixture thought|fixture-signature/);
  });
});
