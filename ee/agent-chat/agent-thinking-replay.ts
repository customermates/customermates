type ReplayedMessage = { role?: unknown; content?: unknown };

export function withoutAgentReasoning<T extends ReplayedMessage>(messages: readonly T[]): T[] {
  const kept: T[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) {
      kept.push(message);
      continue;
    }
    const content = message.content.filter((part) => (part as { type?: unknown } | null)?.type !== "reasoning");
    if (content.length === message.content.length) kept.push(message);
    else if (content.length > 0) kept.push({ ...message, content });
  }
  return kept;
}

export function createAgentThinkingReplay(rejectsEditedHistory: boolean) {
  let sentRequestShape: string | null = null;

  return {
    startSegment() {
      sentRequestShape = null;
    },
    stepOverride<T extends ReplayedMessage>(
      messages: readonly T[],
      activeTools: readonly string[],
      toolChoice: string = "auto",
    ): { messages?: T[] } {
      if (!rejectsEditedHistory) return {};
      const requestShape = `${toolChoice}\n${activeTools.toSorted().join("\n")}`;
      if (requestShape === sentRequestShape) return {};
      sentRequestShape = requestShape;
      return { messages: withoutAgentReasoning(messages) };
    },
  };
}
