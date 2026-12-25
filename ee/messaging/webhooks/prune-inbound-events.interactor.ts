import type { WebhookEventRepo } from "./webhook-event.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { DAY_MS } from "@/core/utils/date";
import { pruneInBatches } from "@/core/utils/prune-in-batches";

import { INBOUND_EVENT_RETENTION_DAYS } from "./webhook-event.repo";

@SystemInteractor
export class PruneInboundEventsInteractor {
  constructor(private readonly repo: Pick<WebhookEventRepo, "pruneInboundEventsUnscoped">) {}

  async invoke(args: { now?: Date } = {}): Promise<{ pruned: number }> {
    const now = args.now ?? new Date();
    const before = new Date(now.getTime() - INBOUND_EVENT_RETENTION_DAYS * DAY_MS);
    return { pruned: await pruneInBatches((limit) => this.repo.pruneInboundEventsUnscoped({ before, limit })) };
  }
}
