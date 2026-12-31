import { describe, expect, it } from "vitest";

import { createAgentThinkingReplay, withoutAgentReasoning } from "../agent-thinking-replay";

const reasoning = (text: string) => ({ type: "reasoning", text, providerOptions: { anthropic: { signature: text } } });
const call = (toolCallId: string) => ({ type: "tool-call", toolCallId, toolName: "search_crm_records", input: {} });
const result = (toolCallId: string) => ({
  type: "tool-result",
  toolCallId,
  toolName: "search_crm_records",
  output: { type: "json", value: { ok: true } },
});

const system = { role: "system", content: "You are Mate." };
const user = { role: "user", content: [{ type: "text", text: "Who owns Acme?" }] };
const firstRound = [
  { role: "assistant", content: [reasoning("look up Acme"), call("call-1")] },
  { role: "tool", content: [result("call-1")] },
];
const secondRound = [
  {
    role: "assistant",
    content: [reasoning("load the inbox tools"), { type: "text", text: "One moment." }, call("call-2")],
  },
  { role: "tool", content: [result("call-2")] },
];

const reasoningTexts = (messages: readonly { role?: unknown; content?: unknown }[]) =>
  messages.flatMap((message) =>
    Array.isArray(message.content)
      ? message.content.flatMap((part: { type?: string; text?: string }) =>
          part.type === "reasoning" ? [part.text] : [],
        )
      : [],
  );

describe("withoutAgentReasoning", () => {
  it("removes every reasoning part and keeps text, tool calls, tool results and their order", () => {
    const stripped = withoutAgentReasoning([system, user, ...firstRound, ...secondRound]);

    expect(reasoningTexts(stripped)).toEqual([]);
    expect(stripped).toEqual([
      system,
      user,
      { role: "assistant", content: [call("call-1")] },
      firstRound[1],
      { role: "assistant", content: [{ type: "text", text: "One moment." }, call("call-2")] },
      secondRound[1],
    ]);
  });

  it("drops an assistant message that held nothing but reasoning, and never changes the messages it was given", () => {
    const onlyReasoning = { role: "assistant", content: [reasoning("nothing to say")] };
    const history = [user, onlyReasoning, user];
    const before = structuredClone(history);

    expect(withoutAgentReasoning(history)).toEqual([user, user]);
    expect(history).toEqual(before);
  });

  it("returns messages without reasoning as the same objects", () => {
    const history = [system, user, { role: "assistant", content: "Acme belongs to Ada." }];
    const stripped = withoutAgentReasoning(history);

    expect(stripped).toEqual(history);
    stripped.forEach((message, index) => expect(message).toBe(history[index]));
  });
});

describe("thinking replay for a model that rejects edited history", () => {
  const tools = ["search_crm_records", "load_toolset"];

  it("changes nothing for a model that accepts edited history", () => {
    const replay = createAgentThinkingReplay(false);
    replay.startSegment();

    expect(replay.stepOverride([user, ...firstRound], tools)).toEqual({});
    expect(replay.stepOverride([user, ...firstRound, ...secondRound], [...tools, "send_email"])).toEqual({});
  });

  it("replays thinking untouched while the tool list of the segment stays the same", () => {
    const replay = createAgentThinkingReplay(true);
    replay.startSegment();

    expect(replay.stepOverride([system, user], tools)).toEqual({ messages: [system, user] });
    expect(replay.stepOverride([system, user, ...firstRound], tools)).toEqual({});
    expect(replay.stepOverride([system, user, ...firstRound, ...secondRound], [...tools].reverse())).toEqual({});
  });

  it("removes all earlier thinking in the step where a tool set is loaded, and keeps what is produced afterwards", () => {
    const replay = createAgentThinkingReplay(true);
    replay.startSegment();
    replay.stepOverride([system, user], tools);
    replay.stepOverride([system, user, ...firstRound], tools);

    const loaded = replay.stepOverride([system, user, ...firstRound, ...secondRound], [...tools, "send_email"]);

    expect(reasoningTexts(loaded.messages ?? [])).toEqual([]);
    expect(loaded.messages).toHaveLength(6);

    const thirdRound = [{ role: "assistant", content: [reasoning("draft the mail"), call("call-3")] }];
    expect(replay.stepOverride([...(loaded.messages ?? []), ...thirdRound], [...tools, "send_email"])).toEqual({});
  });

  it("removes earlier thinking when a tool leaves the list or the step may no longer call tools", () => {
    const replay = createAgentThinkingReplay(true);
    replay.startSegment();
    replay.stepOverride([system, user], [...tools, "web_search"]);

    const withoutSearch = replay.stepOverride([system, user, ...firstRound], tools);
    const closing = replay.stepOverride([system, user, ...firstRound, ...secondRound], tools, "none");

    expect(reasoningTexts(withoutSearch.messages ?? [])).toEqual([]);
    expect(reasoningTexts(closing.messages ?? [])).toEqual([]);
    expect(closing.messages).toHaveLength(6);
  });

  it("removes thinking carried into every new segment, as after an approval, a compaction or a retry", () => {
    const replay = createAgentThinkingReplay(true);
    replay.startSegment();
    replay.stepOverride([system, user], tools);
    replay.stepOverride([system, user, ...firstRound], tools);

    replay.startSegment();
    const resumed = replay.stepOverride([system, user, ...firstRound, ...secondRound], tools);

    expect(reasoningTexts(resumed.messages ?? [])).toEqual([]);
    expect(replay.stepOverride([...(resumed.messages ?? []), ...firstRound], tools)).toEqual({});
  });
});
