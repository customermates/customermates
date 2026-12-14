import type { RoutineTriggerKind } from "@/generated/prisma";

export abstract class SweepDueRoutinesRepo {
  abstract findDueRoutinesUnscoped(
    now: Date,
    limit: number,
  ): Promise<
    {
      id: string;
      companyId: string;
      ownerUserId: string;
      nextRunAt: Date | null;
      triggerKind: RoutineTriggerKind;
    }[]
  >;
  abstract claimDueRoutineUnscoped(args: { routineId: string; expectedNextRunAt: Date; now: Date }): Promise<{
    id: string;
    companyId: string;
    executedByUserId: string;
  } | null>;
  abstract findStaleQueuedRoutineRunsUnscoped(
    before: Date,
    limit: number,
  ): Promise<{ id: string; companyId: string; executedByUserId: string }[]>;
  abstract findOwnersWithRunningRunsUnscoped(limit: number): Promise<string[]>;
}
