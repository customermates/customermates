import {
  INBOUND_EVENT_PRUNE_BATCH_LIMIT,
  INBOUND_EVENT_PRUNE_MAX_BATCHES,
  INBOUND_EVENT_RETENTION_DAYS,
  type WebhookEventRepo,
} from "./webhook-event.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { DAY_MS } from "@/core/utils/date";

@SystemInteractor
export class PruneInboundEventsInteractor {
  constructor(private readonly repo: Pick<WebhookEventRepo, "pruneInboundEventsUnscoped">) {}

  async invoke(args: { now?: Date } = {}): Promise<{ pruned: number }> {
    const now = args.now ?? new Date();
    const before = new Date(now.getTime() - INBOUND_EVENT_RETENTION_DAYS * DAY_MS);
    let pruned = 0;

    for (let batch = 0; batch < INBOUND_EVENT_PRUNE_MAX_BATCHES; batch++) {
      const deleted = await this.repo.pruneInboundEventsUnscoped({ before, limit: INBOUND_EVENT_PRUNE_BATCH_LIMIT });
      pruned += deleted;
      if (deleted < INBOUND_EVENT_PRUNE_BATCH_LIMIT) break;
    }

    return { pruned };
  }
}
