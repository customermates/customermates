import { MINUTE_MS } from "@/core/utils/date";

export type AgentSurface = "chat" | "routine";

export const AGENT_APPROVAL_WINDOW_MS = 30 * MINUTE_MS;

export function isUnattendedSurface(surface: AgentSurface): boolean {
  return surface === "routine";
}

export function approvalWindowMsForSurface(surface: AgentSurface): number {
  return isUnattendedSurface(surface) ? 0 : AGENT_APPROVAL_WINDOW_MS;
}
