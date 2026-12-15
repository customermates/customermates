import { CustomErrorCode } from "@/core/validation/validation.types";

export const DIRECTORY_PRICING_URL = "https://customermates.com/en/pricing";

const NEUTRAL_PLAN_MESSAGES: Partial<Record<string, string>> = {
  [CustomErrorCode.planMemberLimitReached]: "The workspace's current plan does not allow more members.",
  [CustomErrorCode.planRecordLimitReached]:
    "The workspace has reached the number of records its current plan includes; records no longer needed can be moved to Trash.",
  [CustomErrorCode.planWebhooksNotIncluded]: "Webhooks are not included in the workspace's current plan.",
  [CustomErrorCode.routinesRequirePlan]: "Routines are not included in the workspace's current plan.",
  [CustomErrorCode.workspacePlanRequired]:
    "This workspace has no active plan, so API keys and MCP connections do not work.",
  [CustomErrorCode.agentOwnKeyPlanRequired]:
    "Running agents on an own AI key is not included in the workspace's current plan.",
  [CustomErrorCode.storageQuotaExceeded]:
    "The workspace has used all the file storage its current plan includes; removing files frees space.",
};

const NEUTRAL_ENTITLEMENT_MESSAGE = "The workspace's current plan does not include this.";

export function directoryPlanMessage(issue: { customCode?: string; entitlement?: string }): string | null {
  if (issue.customCode && NEUTRAL_PLAN_MESSAGES[issue.customCode])
    return NEUTRAL_PLAN_MESSAGES[issue.customCode] ?? null;
  return issue.entitlement !== undefined ? NEUTRAL_ENTITLEMENT_MESSAGE : null;
}

export const DIRECTORY_PLAN_INSTRUCTION = `Plans: Customermates is a paid product with a free trial; read plans, limits and prices from the documentation or the pricing page, never from memory. When a request needs something the workspace's plan does not include, or a call is refused for a plan limit, say so plainly, give ${DIRECTORY_PRICING_URL} for what each plan includes and carry on with what the plan allows. Never invent prices, discounts or features.`;

export function directoryRateLimitMessage(window: "minute" | "day", limit: number, retryAfterSeconds: number): string {
  const scope = window === "minute" ? "per minute" : "per day";
  const hours = Math.max(1, Math.ceil(retryAfterSeconds / 3600));
  const retry =
    window === "minute"
      ? `Retry in ${Math.max(1, retryAfterSeconds)} seconds.`
      : `The daily limit resets in about ${hours} ${hours === 1 ? "hour" : "hours"}.`;
  return `This workspace's plan allows ${String(limit).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} API and MCP requests ${scope}, and that limit is reached. ${retry} What each plan includes: ${DIRECTORY_PRICING_URL}`;
}
