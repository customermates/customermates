import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";
import type { WebhookMemberAccessReader } from "./webhook-event-access";
import type { CheckedWebhookOwner, WebhookOwnerPauseRepo } from "./webhook-owner-pause.repo";
import type { WebhookOwnerPauseReason } from "./webhook.schema";

import { canSubscribeToWebhookEvent, webhookEventData } from "./webhook-event-access";

export type { CheckedWebhookOwner, WebhookOwnerState } from "./webhook-owner-pause.repo";

export type WebhookPauseNotice = { notify(ids: string[]): Promise<void> };

export function webhookOwnerPauseReason(
  events: readonly string[],
  access: RecordReaderAccess | null,
): WebhookOwnerPauseReason | null {
  if (!access) return "ownerInactive";
  const lost = events.some((event) => webhookEventData(event) !== null && !canSubscribeToWebhookEvent(event, access));
  return lost ? "ownerAccessLost" : null;
}

export class WebhookOwnerGuard {
  constructor(
    private readonly access: WebhookMemberAccessReader,
    private readonly repo: WebhookOwnerPauseRepo,
    private readonly notices: (companyId: string) => WebhookPauseNotice,
  ) {}

  async ownerAccess(companyId: string, ownerUserId: string | null): Promise<RecordReaderAccess | null> {
    return ownerUserId ? this.access.readerAccess(companyId, ownerUserId) : null;
  }

  async pause(companyId: string, webhooks: CheckedWebhookOwner[], reason: WebhookOwnerPauseReason): Promise<string[]> {
    const paused = await this.repo.pauseForOwnerUnscoped(companyId, webhooks, reason);
    if (paused.length) await this.notices(companyId).notify(paused);
    return paused;
  }

  async review(companyId: string): Promise<string[]> {
    const webhooks = await this.repo.findEnabledWebhookOwnersUnscoped(companyId);
    const accessByMember = new Map<string | null, Promise<RecordReaderAccess | null>>();
    const accessOf = (userId: string | null) => {
      let access = accessByMember.get(userId);
      if (!access) {
        access = this.ownerAccess(companyId, userId);
        accessByMember.set(userId, access);
      }
      return access;
    };
    const byReason = new Map<WebhookOwnerPauseReason, CheckedWebhookOwner[]>();
    for (const webhook of webhooks) {
      const reason =
        webhookOwnerPauseReason(webhook.events, await accessOf(webhook.ownerUserId)) ??
        (webhook.recordOwnerUserId && !(await accessOf(webhook.recordOwnerUserId)) ? "ownerInactive" : null);
      if (reason)
        byReason.set(reason, [...(byReason.get(reason) ?? []), { id: webhook.id, ownerUserId: webhook.ownerUserId }]);
    }
    const paused: string[] = [];
    for (const [reason, checked] of byReason) paused.push(...(await this.pause(companyId, checked, reason)));
    return paused;
  }
}
