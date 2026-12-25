import type { PruneRoutineRunsRepo } from "./prune-routine-runs.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { DAY_MS } from "@/core/utils/date";

import { ROUTINE_RUN_PRUNE_BATCH_LIMIT, ROUTINE_RUN_RETENTION_DAYS } from "./routine-run-limits";

@SystemInteractor
export class PruneRoutineRunsInteractor {
  constructor(private repo: PruneRoutineRunsRepo) {}

  async invoke(args: { now?: Date } = {}): Promise<{ pruned: number }> {
    const now = args.now ?? new Date();
    const before = new Date(now.getTime() - ROUTINE_RUN_RETENTION_DAYS * DAY_MS);
    let pruned = 0;
    for (;;) {
      const expired = await this.repo.findExpiredRoutineRunsUnscoped(before, ROUTINE_RUN_PRUNE_BATCH_LIMIT);
      if (expired.length === 0) break;

      const deleted = await this.repo.deleteRoutineRunsUnscoped(expired.map((run) => run.id));
      pruned += deleted;
      if (deleted === 0 || expired.length < ROUTINE_RUN_PRUNE_BATCH_LIMIT) break;
    }

    return { pruned };
  }
}
