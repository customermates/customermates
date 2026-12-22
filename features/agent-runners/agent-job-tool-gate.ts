import type { McpTool, McpToolExecutionResult } from "@/features/mcp-tools/mcp-tool";
import type { AgentJobRequest } from "./agent-job-request-context";

import { requiresApproval } from "@/ee/agent-chat/gated-tools";
import { internalToolIdentity } from "@/ee/agent-chat/tool-identity";
import { AGENT_JOB_MAX_TOOL_CALLS } from "@/features/agent-jobs/agent-job.schema";
import { agentJobToolPolicyRefusal, isAgentJobOutwardCall } from "@/features/agent-jobs/agent-job-tool-policy";
import { mcpMessageFailure } from "@/features/mcp-tools/utils";

export const AGENT_JOB_UNATTENDED_REFUSAL = "Not available in an agent run: nobody can answer or approve.";
export const AGENT_JOB_TOOL_LIMIT_REFUSAL =
  "The tool call limit of this run is reached. Stop, and report what is done and what remains.";

export type AgentJobToolCounter = (keyId: string, limit: number) => Promise<boolean>;
export type AgentJobOutwardGate = { untrusted: boolean; outwardToolsOff: boolean };
export type AgentJobOutwardGateSource = (
  job: Pick<AgentJobRequest, "companyId" | "jobId">,
) => Promise<AgentJobOutwardGate>;

type GatedJob = Pick<AgentJobRequest, "keyId" | "companyId" | "jobId" | "ruleChain">;

const OPEN: AgentJobOutwardGate = { untrusted: false, outwardToolsOff: false };

function refusal(message: string): McpToolExecutionResult {
  const { text, failure } = mcpMessageFailure(message);
  return { ok: false, result: text, failure };
}

async function storedJobOutwardGate(job: Pick<AgentJobRequest, "companyId" | "jobId">): Promise<AgentJobOutwardGate> {
  const { getAgentJobRepo } = await import("@/core/di");
  const stored = await getAgentJobRepo().findOutwardStandingUnscoped(job.companyId, job.jobId);
  if (!stored) return { untrusted: true, outwardToolsOff: true };
  return { untrusted: stored.promptUntrusted, outwardToolsOff: stored.runnerOutwardToolsOff };
}

export function agentJobToolNeedsApproval(tool: Pick<McpTool, "name" | "annotations">, input: unknown): boolean {
  return requiresApproval(internalToolIdentity(tool.name), tool, input);
}

export async function agentJobToolRefusal(
  request: GatedJob,
  tool: Pick<McpTool, "name" | "annotations">,
  input: unknown,
  count: AgentJobToolCounter,
  outwardGate: AgentJobOutwardGateSource = storedJobOutwardGate,
): Promise<McpToolExecutionResult | null> {
  if (!(await count(request.keyId, AGENT_JOB_MAX_TOOL_CALLS))) return refusal(AGENT_JOB_TOOL_LIMIT_REFUSAL);
  const gate = isAgentJobOutwardCall(tool.name, input) ? await outwardGate(request) : OPEN;
  const refused = agentJobToolPolicyRefusal(tool.name, input, { ...gate, ruleChain: request.ruleChain });
  if (refused) return refusal(refused);
  if (agentJobToolNeedsApproval(tool, input)) return refusal(AGENT_JOB_UNATTENDED_REFUSAL);
  return null;
}
