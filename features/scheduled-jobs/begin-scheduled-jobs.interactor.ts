import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { AutomationRuleRepo } from "@/features/automation-rules/automation-rule.repo";
import type { ExpiredTrashRepo } from "@/features/trash/expired-trash.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { logRuntimeEvent } from "@/core/utils/audit-log";
import { DAY_MS } from "@/core/utils/date";
import { TRASH_RETENTION_DAYS } from "@/features/trash/trash-retention";

export type ScheduledJobsStart = { keepRemovedFiles: boolean; datesFrom: Date | null };

@SystemInteractor
export class BeginScheduledJobsInteractor {
  constructor(
    private readonly background: Pick<BackgroundTaskService, "dispatch" | "firstStartedAt">,
    private readonly trash: Pick<ExpiredTrashRepo, "postponeExpiryUnscoped">,
    private readonly rules: Pick<AutomationRuleRepo, "hasTimedRunBeforeUnscoped">,
  ) {}

  async invoke(now = new Date()): Promise<ScheduledJobsStart> {
    const begun = await this.background.firstStartedAt("begin-scheduled-jobs");
    const startedAt = begun ?? now;
    const purgedAt = await this.background.firstStartedAt("purge-trash");
    const keepUntil =
      purgedAt && purgedAt < startedAt ? null : new Date(startedAt.getTime() + TRASH_RETENTION_DAYS * DAY_MS);

    if (!begun) {
      if (keepUntil) await this.keepTrash(keepUntil);
      await this.background.dispatch("begin-scheduled-jobs", { startedAt: now.toISOString() });
    }

    return {
      keepRemovedFiles: keepUntil !== null && now < keepUntil,
      datesFrom: (await this.rules.hasTimedRunBeforeUnscoped(startedAt)) ? null : startedAt,
    };
  }

  private async keepTrash(until: Date): Promise<void> {
    const items = await this.trash.postponeExpiryUnscoped(until);
    if (items === 0) return;
    const day = until.toISOString().slice(0, 10);
    logRuntimeEvent({
      level: "info",
      kind: "scheduled-jobs",
      message: `The scheduled jobs have not emptied Trash here before. From ${day} on they permanently delete what is in Trash now (items: ${items}) and files removed from records. Restore what you want to keep before that day. To switch these jobs off, set SELF_HOSTED_SCHEDULER=off in .env; this needs the current docker-compose.yml.`,
    });
  }
}
