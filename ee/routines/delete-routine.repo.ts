import type { RoutineDto } from "./routine.schema";

export abstract class DeleteRoutineRepo {
  abstract isActiveSystemAdministrator(userId: string): Promise<boolean>;
  abstract trashRoutineUnlessRunningOrThrow(id: string, now: Date): Promise<RoutineDto | null>;
}
