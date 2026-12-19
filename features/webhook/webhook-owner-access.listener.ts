import type { DomainEventHandlers } from "@/features/event/domain-event.listener";
import type { WebhookOwnerReviewScheduler } from "./webhook-owner-review-scheduler";

import { DomainEvent } from "@/features/event/domain-events";
import { DomainEventListener } from "@/features/event/domain-event.listener";

export class WebhookOwnerAccessListener extends DomainEventListener {
  readonly handlers: DomainEventHandlers;

  constructor(private scheduler: WebhookOwnerReviewScheduler) {
    super();

    this.handlers = {
      [DomainEvent.USER_UPDATED]: ({ companyId, payload }) =>
        "role" in payload.changes ? this.scheduler.schedule(companyId) : Promise.resolve(),
      [DomainEvent.ROLE_UPDATED]: ({ companyId }) => this.scheduler.schedule(companyId),
      [DomainEvent.ROLE_DELETED]: ({ companyId }) => this.scheduler.schedule(companyId),
    };
  }
}
