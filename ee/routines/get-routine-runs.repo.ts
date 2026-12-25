import type { RoutineRunPage } from "./routine-history";
import type { DateIdCursor } from "@/core/utils/date-id-cursor";

export abstract class GetRoutineRunsRepo {
  abstract assertReadableRoutineOrThrow(routineId: string): Promise<void>;
  abstract getRoutineRuns(routineId: string, limit: number, cursor: DateIdCursor | null): Promise<RoutineRunPage>;
}
