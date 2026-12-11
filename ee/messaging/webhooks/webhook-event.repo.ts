import { type MessagingInboundEvent, MessagingInboundEventSource } from "@/generated/prisma";

export const WEBHOOK_INBOUND_SOURCE = MessagingInboundEventSource.webhook;
export const WEBHOOK_REPROCESS_MAX_ATTEMPTS = 10;
export const WEBHOOK_REPROCESS_MAX_AGE_DAYS = 30;
export const INBOUND_EVENT_RETENTION_DAYS = 30;
export const INBOUND_EVENT_PRUNE_BATCH_LIMIT = 1_000;
export const INBOUND_EVENT_PRUNE_MAX_BATCHES = 20;

type InboundEventRow = Pick<MessagingInboundEvent, "id" | "payload" | "processed" | "receivedAt">;

export abstract class WebhookEventRepo {
  abstract createWebhookEventUnscoped(args: {
    source: MessagingInboundEventSource;
    payload: unknown;
  }): Promise<{ id: string }>;
  abstract findWebhookEventByIdOrThrowUnscoped(id: string): Promise<InboundEventRow>;
  abstract markWebhookEventProcessedUnscoped(id: string): Promise<void>;
  abstract markWebhookEventFailedUnscoped(args: {
    id: string;
    error: string;
    terminal: boolean;
    unipileMessageId?: string | null;
  }): Promise<Pick<MessagingInboundEvent, "attemptCount">>;
  abstract findReprocessableEventIdsUnscoped(args: {
    olderThan: Date;
    maxAgeDays: number;
    maxAttempts: number;
    limit: number;
  }): Promise<string[]>;
  abstract listConnectedAccountIdsUnscoped(unipileAccountId: string): Promise<string[]>;
  abstract countRecentEmailDeletesUnscoped(args: { unipileAccountId: string; since: Date }): Promise<number>;
  abstract pruneInboundEventsUnscoped(args: { before: Date; limit: number }): Promise<number>;
  abstract deleteProviderAccountEventsUnscoped(unipileAccountId: string): Promise<number>;
}
