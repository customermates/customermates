import type { ScheduleTriggerSchema } from "./automation-rule.schema";
import type { z } from "zod";

import { nextCronOccurrence, parseCronExpression } from "@/ee/routines/routine-schedule";
import { HOUR_MS } from "@/core/utils/date";

type ScheduleTrigger = Pick<z.output<typeof ScheduleTriggerSchema>, "cronExpression" | "timezone">;

export const AUTOMATION_SCHEDULE_CATCH_UP_MS = HOUR_MS;

export function nextScheduleFireAt(trigger: ScheduleTrigger, after: Date): Date | null {
  const parsed = parseCronExpression(trigger.cronExpression);
  return parsed.ok ? nextCronOccurrence(parsed.cron, after, trigger.timezone ?? "UTC") : null;
}

export function scheduleOccurrenceKey(fireAt: Date): string {
  return `schedule:${fireAt.toISOString()}`;
}

export function scheduleOccurrenceMissed(fireAt: Date, now: Date): boolean {
  return now.getTime() - fireAt.getTime() > AUTOMATION_SCHEDULE_CATCH_UP_MS;
}
