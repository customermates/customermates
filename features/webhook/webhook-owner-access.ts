import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";
import type { WebhookMemberAccessReader } from "./webhook-event-access";
import type { WebhookOwnerPauseReason } from "./webhook.schema";

import { canSubscribeToWebhookEvent, webhookEventData } from "./webhook-event-access";

export type WebhookOwnerState = { id: string; ownerUserId: string | null; events: readonly string[] };

export abstract class WebhookOwnerPauseRepo {
  abstract findEnabledWebhookOwnersUnscoped(companyId: string): Promise<WebhookOwnerState[]>;
  /** Pauses the enabled webhooks among `ids` and their record subscriptions; returns the ids it paused. */
  abstract pauseForOwnerUnscoped(companyId: string, ids: string[], reason: WebhookOwnerPauseReason): Promise<string[]>;
}

export type WebhookPauseNotice = { notify(ids: string[]): Promise<void> };

/**
 * Why a webhook must stop delivering because of its owner, or null while the owner may still receive every event it
 * subscribes to. A webhook without an owner, or whose owner is no longer an active member with a role, is
 * `ownerInactive`; an owner who can no longer read one of its events is `ownerAccessLost`. Retired events, which no
 * longer deliver anything, are not checked.
 */
export function webhookOwnerPauseReason(
  events: readonly string[],
  access: RecordReaderAccess | null,
): WebhookOwnerPauseReason | null {
  if (!access) return "ownerInactive";
  const lost = events.some((event) => webhookEventData(event) !== null && !canSubscribeToWebhookEvent(event, access));
  return lost ? "ownerAccessLost" : null;
}

/** Checks the current access of a webhook's owner and pauses the webhook, with a visible reason, when it is gone. */
export class WebhookOwnerGuard {
  constructor(
    private readonly access: WebhookMemberAccessReader,
    private readonly repo: WebhookOwnerPauseRepo,
    private readonly notices: (companyId: string) => WebhookPauseNotice,
  ) {}

  async ownerAccess(companyId: string, ownerUserId: string | null): Promise<RecordReaderAccess | null> {
    return ownerUserId ? this.access.readerAccess(companyId, ownerUserId) : null;
  }

  async pause(companyId: string, ids: string[], reason: WebhookOwnerPauseReason): Promise<string[]> {
    const paused = await this.repo.pauseForOwnerUnscoped(companyId, ids, reason);
    if (paused.length) await this.notices(companyId).notify(paused);
    return paused;
  }

  /** Pauses every enabled webhook of the workspace whose owner can no longer receive its events. */
  async review(companyId: string): Promise<string[]> {
    const webhooks = await this.repo.findEnabledWebhookOwnersUnscoped(companyId);
    const accessByOwner = new Map<string | null, Promise<RecordReaderAccess | null>>();
    const byReason = new Map<WebhookOwnerPauseReason, string[]>();
    for (const webhook of webhooks) {
      let access = accessByOwner.get(webhook.ownerUserId);
      if (!access) {
        access = this.ownerAccess(companyId, webhook.ownerUserId);
        accessByOwner.set(webhook.ownerUserId, access);
      }
      const reason = webhookOwnerPauseReason(webhook.events, await access);
      if (reason) byReason.set(reason, [...(byReason.get(reason) ?? []), webhook.id]);
    }
    const paused: string[] = [];
    for (const [reason, ids] of byReason) paused.push(...(await this.pause(companyId, ids, reason)));
    return paused;
  }
}
