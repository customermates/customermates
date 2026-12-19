import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { WebhookOwnerReviewScheduler } from "./webhook-owner-review-scheduler";

import * as ErrorReporter from "@/core/observability/server";

export class WebhookOwnerReviewDispatcher implements WebhookOwnerReviewScheduler {
  constructor(private readonly backgroundTaskService: Pick<BackgroundTaskService, "dispatch">) {}

  async schedule(companyId: string): Promise<void> {
    try {
      await this.backgroundTaskService.dispatch("review-webhook-owners", { companyId });
    } catch (error) {
      ErrorReporter.captureException(error, { tags: { kind: "webhook-owner-review" } });
    }
  }
}
