import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { SweepDueRoutinesRepo } from "./sweep-due-routines.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { MINUTE_MS } from "@/core/utils/date";

const DUE_BATCH_LIMIT = 200;
const STALE_QUEUED_BATCH_LIMIT = 100;
const STALE_QUEUED_MIN_AGE_MS = 2 * MINUTE_MS;

@SystemInteractor
export class SweepDueRoutinesInteractor {
  constructor(
    private repo: SweepDueRoutinesRepo,
    private backgroundTaskService: BackgroundTaskService,
  ) {}

  async invoke(now = new Date()): Promise<{ claimed: number; redispatched: number; reconciling: number }> {
    const due = await this.repo.findDueRoutinesUnscoped(now, DUE_BATCH_LIMIT);

    let claimed = 0;
    for (const routine of due) {
      if (!routine.nextRunAt) continue;

      const run = await this.repo.claimDueRoutineUnscoped({
        routineId: routine.id,
        expectedNextRunAt: routine.nextRunAt,
        now,
      });
      if (!run) continue;

      claimed += 1;
      await this.backgroundTaskService.dispatch("run-routine", {
        routineRunId: run.id,
        companyId: run.companyId,
        ownerUserId: run.executedByUserId,
      });
    }

    const stale = await this.repo.findStaleQueuedRoutineRunsUnscoped(
      new Date(now.getTime() - STALE_QUEUED_MIN_AGE_MS),
      STALE_QUEUED_BATCH_LIMIT,
    );

    for (const run of stale) {
      await this.backgroundTaskService.dispatch("run-routine", {
        routineRunId: run.id,
        companyId: run.companyId,
        ownerUserId: run.executedByUserId,
      });
    }

    const owners = await this.repo.findOwnersWithRunningRunsUnscoped(DUE_BATCH_LIMIT);
    for (const ownerUserId of owners) {
      await this.backgroundTaskService.dispatch("reconcile-routine-runs", {
        ownerUserId,
      });
    }

    return { claimed, redispatched: stale.length, reconciling: owners.length };
  }
}
