import type { RoutineRunStatus } from "@/generated/prisma";

export abstract class FailRoutineRunRepo {
  abstract findRoutineRunForStartUnscoped(routineRunId: string): Promise<{
    id: string;
    executedByUserId: string;
    status: RoutineRunStatus;
    routine: { id: string };
  } | null>;
  abstract settleRoutineRunUnscoped(args: {
    routineRunId: string;
    routineId: string;
    expectedStatus: RoutineRunStatus;
    expectedTurnRequestId?: string | null;
    status: RoutineRunStatus;
    error?: string | null;
    now: Date;
  }): Promise<boolean>;
}
