import type { WorkspaceSetupPhase, WorkspaceSetupRecord } from "./workspace-setup.schema";

import { z } from "zod";

import { DAY_MS } from "@/core/utils/date";

import {
  WORKSPACE_SETUP_FAILURES,
  WORKSPACE_SETUP_PHASES,
  WORKSPACE_SETUP_PHASE_DEPENDENCIES,
} from "./workspace-setup.schema";
import { SETTLED_SETUP_PHASES, setupPhaseOpen, setupPhaseRetryable } from "./workspace-setup-phases";

export const SETUP_RETRY_OFFER_MS = 14 * DAY_MS;

export const UnfinishedSetupSchema = z
  .object({
    setupId: z.uuid(),
    building: z.boolean(),
    failedPhases: z.array(
      z.object({ key: z.enum(WORKSPACE_SETUP_PHASES), error: z.enum(WORKSPACE_SETUP_FAILURES).nullable() }).strict(),
    ),
  })
  .strict();
export type UnfinishedSetup = z.infer<typeof UnfinishedSetupSchema>;

export function unfinishedSetup(setup: WorkspaceSetupRecord, now: Date): UnfinishedSetup | null {
  if (!setup.confirmedAt || now.getTime() - setup.confirmedAt.getTime() > SETUP_RETRY_OFFER_MS) return null;
  const completed = (phase: WorkspaceSetupPhase) => setup.phases[phase]?.status === "completed";
  const retryable = WORKSPACE_SETUP_PHASES.filter((phase) => setupPhaseRetryable(setup, phase, now));
  const failedPhases = retryable
    .filter((phase) => WORKSPACE_SETUP_PHASE_DEPENDENCIES[phase].every(completed))
    .map((key) => ({ key, error: setup.phases[key]?.error ?? null }));
  const building = WORKSPACE_SETUP_PHASES.some((phase) => {
    if (retryable.includes(phase) || !setupPhaseOpen(setup.status, phase)) return false;
    const state = setup.phases[phase];
    return state ? !SETTLED_SETUP_PHASES.has(state.status) : setup.status === "building";
  });
  return building || failedPhases.length ? { setupId: setup.id, building, failedPhases } : null;
}
