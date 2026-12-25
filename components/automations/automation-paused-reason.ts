import {
  ROUTINE_DISABLED_REASON_ADMIN_PAUSED,
  ROUTINE_DISABLED_REASON_OWNER_PAUSED,
  ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE,
} from "@/ee/routines/routine-disabled-reason";
import { ROUTINE_DISABLED_REASON_REPEATED_FAILURES } from "@/ee/routines/routine-run-limits";
import {
  AUTOMATION_DISABLED_REASON_BY_USER,
  AUTOMATION_DISABLED_REASON_OWNER_INACTIVE,
  AUTOMATION_DISABLED_REASON_OWNER_MISSING,
  AUTOMATION_DISABLED_REASON_PLAN_PAUSED,
} from "@/features/automation-rules/automation-disabled-reason";

export const AUTOMATION_PAUSED_REASONS = [
  "adminPaused",
  "disabledByUser",
  "ownerInactive",
  "ownerMissing",
  "planPaused",
  "repeatedFailures",
] as const;

export type AutomationPausedReason = (typeof AUTOMATION_PAUSED_REASONS)[number];

const PAUSED_REASON_BY_STORED_REASON = new Map<string, AutomationPausedReason>([
  [AUTOMATION_DISABLED_REASON_BY_USER, "disabledByUser"],
  [AUTOMATION_DISABLED_REASON_OWNER_INACTIVE, "ownerInactive"],
  [AUTOMATION_DISABLED_REASON_OWNER_MISSING, "ownerMissing"],
  [AUTOMATION_DISABLED_REASON_PLAN_PAUSED, "planPaused"],
  [ROUTINE_DISABLED_REASON_ADMIN_PAUSED, "adminPaused"],
  [ROUTINE_DISABLED_REASON_OWNER_PAUSED, "disabledByUser"],
  [ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE, "ownerInactive"],
  [ROUTINE_DISABLED_REASON_REPEATED_FAILURES, "repeatedFailures"],
]);

export function automationPausedReason(item: {
  enabled?: boolean;
  disabledReason?: string | null;
}): AutomationPausedReason | null {
  if (item.enabled || !item.disabledReason) return null;
  return PAUSED_REASON_BY_STORED_REASON.get(item.disabledReason) ?? null;
}
