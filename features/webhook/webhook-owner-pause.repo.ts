import type { WebhookOwnerPauseReason } from "./webhook.schema";

export type WebhookOwnerState = {
  id: string;
  ownerUserId: string | null;
  recordOwnerUserId: string | null;
  events: readonly string[];
};

export type CheckedWebhookOwner = { id: string; ownerUserId: string | null };

export abstract class WebhookOwnerPauseRepo {
  abstract findEnabledWebhookOwnersUnscoped(companyId: string): Promise<WebhookOwnerState[]>;
  abstract pauseForOwnerUnscoped(
    companyId: string,
    webhooks: CheckedWebhookOwner[],
    reason: WebhookOwnerPauseReason,
  ): Promise<string[]>;
}
