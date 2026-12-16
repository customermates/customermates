import type { DomainEventHandlers } from "@/features/event/domain-event.listener";
import type { WebhookOwnerGuard } from "./webhook-owner-access";

import * as ErrorReporter from "@/core/observability/server";
import { DomainEvent } from "@/features/event/domain-events";
import { DomainEventListener } from "@/features/event/domain-event.listener";

/**
 * A member's status or role, or a role's permissions, decide whether a webhook owner still has access. After such a
 * change the workspace's webhooks are reviewed at once, so a webhook whose owner lost access shows as paused before
 * its next delivery (which checks the owner's access again in any case).
 */
export class WebhookOwnerAccessListener extends DomainEventListener {
  readonly handlers: DomainEventHandlers;

  constructor(private readonly owners: Pick<WebhookOwnerGuard, "review">) {
    super();

    const review = async ({ companyId }: { companyId: string }) => {
      try {
        await this.owners.review(companyId);
      } catch (error) {
        // The member or role change itself must not fail because of this review; the next delivery checks again.
        ErrorReporter.captureException(error, {
          level: "warning",
          tags: { companyId, outcome: "webhook_owner_review" },
        });
      }
    };
    this.handlers = {
      [DomainEvent.USER_UPDATED]: review,
      [DomainEvent.ROLE_UPDATED]: review,
      [DomainEvent.ROLE_DELETED]: review,
    };
  }
}
