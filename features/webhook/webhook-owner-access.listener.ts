import type { DomainEventHandlers } from "@/features/event/domain-event.listener";
import type { WebhookOwnerGuard } from "./webhook-owner-access";

import * as ErrorReporter from "@/core/observability/server";
import { afterCommit } from "@/core/decorators/after-commit";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { DomainEvent } from "@/features/event/domain-events";
import { DomainEventListener } from "@/features/event/domain-event.listener";

export class WebhookOwnerAccessListener extends DomainEventListener {
  readonly handlers: DomainEventHandlers;

  constructor(private readonly owners: Pick<WebhookOwnerGuard, "review">) {
    super();

    const review = ({ companyId }: { companyId: string }) =>
      afterCommit(async () => {
        try {
          await runInTransaction(() => this.owners.review(companyId), { companyId });
        } catch (error) {
          ErrorReporter.captureException(error, {
            level: "warning",
            tags: { companyId, outcome: "webhook_owner_review" },
          });
        }
      });
    this.handlers = {
      [DomainEvent.USER_UPDATED]: review,
      [DomainEvent.ROLE_UPDATED]: review,
      [DomainEvent.ROLE_DELETED]: review,
    };
  }
}
