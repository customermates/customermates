import type { DomainEventHandlers } from "@/features/event/domain-event.listener";
import type { WelcomeEmailDispatcher } from "./welcome-email-dispatcher";

import { DomainEvent } from "@/features/event/domain-events";
import { DomainEventListener } from "@/features/event/domain-event.listener";
import { Status } from "@/generated/prisma";

export class WelcomeEmailListener extends DomainEventListener {
  readonly handlers: DomainEventHandlers;

  constructor(private dispatcher: Pick<WelcomeEmailDispatcher, "dispatch">) {
    super();

    this.handlers = {
      [DomainEvent.USER_REGISTERED]: ({ entityId, payload }) => this.welcome(entityId, payload.status),
      [DomainEvent.USER_UPDATED]: ({ entityId, payload }) => this.welcome(entityId, payload.changes.status?.current),
    };
  }

  private welcome(userId: string, status: unknown): Promise<void> {
    if (status === Status.active) this.dispatcher.dispatch(userId);
    return Promise.resolve();
  }
}
