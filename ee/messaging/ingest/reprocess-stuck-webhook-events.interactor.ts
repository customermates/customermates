import {
  WEBHOOK_REPROCESS_MAX_AGE_DAYS,
  WEBHOOK_REPROCESS_MAX_ATTEMPTS,
  type WebhookEventRepo,
} from "../webhooks/webhook-event.repo";
import type { ProcessUnipileWebhookInteractor } from "../webhooks/process-unipile-webhook.interactor";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { MINUTE_MS } from "@/core/utils/date";

const REPROCESS_MIN_AGE_MS = 5 * MINUTE_MS;
const REPROCESS_BATCH_LIMIT = 500;

@SystemInteractor
export class ReprocessStuckWebhookEventsInteractor {
  constructor(
    private repo: WebhookEventRepo,
    private processor: ProcessUnipileWebhookInteractor,
  ) {}

  async invoke(): Promise<void> {
    const ids = await this.repo.findReprocessableEventIdsUnscoped({
      olderThan: new Date(Date.now() - REPROCESS_MIN_AGE_MS),
      maxAgeDays: WEBHOOK_REPROCESS_MAX_AGE_DAYS,
      maxAttempts: WEBHOOK_REPROCESS_MAX_ATTEMPTS,
      limit: REPROCESS_BATCH_LIMIT,
    });

    for (const id of ids) {
      try {
        const { rateLimited } = await this.processor.invoke({ id });
        if (rateLimited) break;
      } catch {
        continue;
      }
    }
  }
}
