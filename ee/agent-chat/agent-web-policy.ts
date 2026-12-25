import { jsonObject } from "@/core/utils/json-object";

import { AGENT_WEB_SEARCH_TOOL_NAME } from "./agent-web-search";

export function isAgentWebTool(name: string) {
  return name === AGENT_WEB_SEARCH_TOOL_NAME;
}

export function agentBatchContainsWebCall(messages: readonly unknown[] = [], toolCallId: string) {
  for (const raw of [...messages].reverse()) {
    const message = jsonObject(raw);
    if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
    const parts = message.content.map(jsonObject);
    if (!parts.some((part) => part?.type === "tool-call" && part.toolCallId === toolCallId)) continue;
    return parts.some(
      (part) => part?.type === "tool-call" && typeof part.toolName === "string" && isAgentWebTool(part.toolName),
    );
  }
  return true;
}

export function isSuccessfulAgentWebResult(value: unknown): boolean {
  const result = jsonObject(value);
  if (!result || result.type === "error-text" || result.type === "error-json") return false;
  if (result.type === "json") return isSuccessfulAgentWebResult(result.value);
  if (result.ok === false || result.error || result.isError === true) return false;
  return result.ok === true || Array.isArray(result.results) || Array.isArray(result.sources);
}
