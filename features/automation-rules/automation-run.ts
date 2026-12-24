import { z } from "zod";

import type { AutomationEffectOutcome } from "./automation-rule.schema";

import { MINUTE_MS } from "@/core/utils/date";

import { AutomationEffectOutcomeSchema } from "./automation-rule.schema";

export const AUTOMATION_RUN_STALE_MS = 10 * MINUTE_MS;

const RunProgressSchema = z.looseObject({ effects: z.array(AutomationEffectOutcomeSchema) });

export function storedRunEffects(outcome: unknown): AutomationEffectOutcome[] | null {
  const progress = RunProgressSchema.safeParse(outcome);
  return progress.success ? progress.data.effects : null;
}
