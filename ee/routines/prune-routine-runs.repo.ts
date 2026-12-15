export abstract class PruneRoutineRunsRepo {
  abstract findExpiredRoutineRunsUnscoped(
    before: Date,
    limit: number,
  ): Promise<{ id: string; conversationId: string | null }[]>;
  abstract deleteRoutineRunsUnscoped(runIds: string[]): Promise<number>;
}
