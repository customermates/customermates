import type { ChipColor } from "@/constants/chip-colors";
import type { AgentJobStatusValue } from "@/features/agent-jobs/agent-job.schema";

export const AGENT_JOB_STATUS_CHIP_COLOR = {
  queued: "secondary",
  claimed: "info",
  running: "info",
  succeeded: "success",
  failed: "destructive",
  timedOut: "warning",
  cancelled: "secondary",
} as const satisfies Record<AgentJobStatusValue, ChipColor>;

const DOT_CLASS = {
  secondary: "bg-muted-foreground",
  info: "bg-info",
  success: "bg-success",
  destructive: "bg-destructive",
  warning: "bg-warning",
} as const satisfies Partial<Record<ChipColor, string>>;

export function agentJobStatusDotClass(status: AgentJobStatusValue): string {
  return DOT_CLASS[AGENT_JOB_STATUS_CHIP_COLOR[status]];
}
