import { z } from "zod";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Enforce } from "@/core/decorators/enforce.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { HOUR_MS } from "@/core/utils/date";
import type { RecordRecipientReader } from "@/features/records/record-recipient-reader";
import type { WebhookDeliveryQueueRepo } from "./webhook-delivery-queue.repo";
import type { WebhookTransportResult, WebhookTransportService } from "./webhook-transport.service";
import { WEBHOOK_PREFLIGHT_FAILURE_STATUS } from "./webhook-transport.service";
import { eventEnvelope, type EventEnvelope } from "@/features/event/event-envelope";
import { parseStoredWebhookHeaders } from "./webhook-headers";
import { canReceiveNonRecordWebhookEvent, webhookOwnerPauseReason } from "./webhook-event-access";
import type { WebhookOwnerGuard } from "./webhook-owner-guard";
import { WEBHOOK_PAUSE_REASON_OWNER_INACTIVE } from "./webhook-pause-reason";
import type { WebhookOwnerPauseReason } from "./webhook.schema";

const Schema = z.object({ deliveryId: z.uuid(), companyId: z.uuid() });
export type DeliverWebhookPayload = z.infer<typeof Schema>;
type DeliveryOutcome = {
  status: "success" | "failed" | "pending" | "missing";
  statusCode: number | null;
  responseMessage: string | null;
  nextAttemptAt?: string;
};
const RETRYABLE_4XX = new Set([408, 425, 429]);
const MAX_ATTEMPTS = 10;
const FIRST_RETRY_MS = 10_000;

export const WEBHOOK_OWNER_PAUSE_MESSAGES: Record<WebhookOwnerPauseReason, string> = {
  ownerInactive: "Webhook paused: its owner is no longer an active member",
  ownerAccessLost: "Webhook paused: its owner can no longer read one of its events",
};

type OwnerPause = { pause: WebhookOwnerPauseReason; webhookId: string; ownerUserId: string | null };
type PreparedDelivery = OwnerPause | Parameters<WebhookTransportService["post"]>[0] | null;

@SystemInteractor
export class DeliverWebhookInteractor {
  constructor(
    private readonly queue: WebhookDeliveryQueueRepo,
    private readonly reader: RecordRecipientReader,
    private readonly transport: WebhookTransportService,
    private readonly owners: WebhookOwnerGuard,
  ) {}

  @Enforce(Schema)
  async invoke(input: DeliverWebhookPayload): Promise<DeliveryOutcome> {
    const claim = await this.queue.claimUnscoped(input.companyId, input.deliveryId, new Date());
    if (claim.status === "missing") return { status: "missing", statusCode: null, responseMessage: null };
    if (claim.status === "complete")
      return { status: claim.success ? "success" : "failed", statusCode: null, responseMessage: null };
    if (claim.status === "deferred") {
      return {
        status: "pending",
        statusCode: null,
        responseMessage: null,
        nextAttemptAt: claim.nextAttemptAt.toISOString(),
      };
    }
    const prepared = await runInTransaction(
      async (): Promise<PreparedDelivery> => {
        const state = await this.queue.contextUnscoped(input.companyId, input.deliveryId, claim.token);
        if (!state) return null;
        const { delivery, webhook, event, subscription } = state;
        if (
          !webhook ||
          !event ||
          !webhook.enabled ||
          webhook.url !== delivery.url ||
          !webhook.events.includes(delivery.event)
        )
          return null;
        const owner = { webhookId: webhook.id, ownerUserId: webhook.ownerUserId };
        const { ownerUserId } = webhook;
        const ownerAccess = ownerUserId ? await this.owners.ownerAccess(input.companyId, ownerUserId) : null;
        if (!ownerUserId || !ownerAccess) return { pause: WEBHOOK_PAUSE_REASON_OWNER_INACTIVE, ...owner };
        const ownerReason = webhookOwnerPauseReason(webhook.events, ownerAccess);
        if (ownerReason) return { pause: ownerReason, ...owner };
        if (event.subjectKind !== "record" && !canReceiveNonRecordWebhookEvent(event, ownerAccess)) return null;
        let requestBody: EventEnvelope | null = eventEnvelope(event);
        if (event.subjectKind === "record") {
          if (!subscription || !subscription.enabled || subscription.revision !== delivery.subscriptionRevision)
            return null;
          if (subscription.ownerUserId !== webhook.ownerUserId) {
            if (!(await this.owners.ownerAccess(input.companyId, subscription.ownerUserId)))
              return { pause: WEBHOOK_PAUSE_REASON_OWNER_INACTIVE, ...owner };
            const ownerReads = await this.reader.readEvent({
              companyId: input.companyId,
              userId: ownerUserId,
              eventId: event.id,
            });
            if (!ownerReads) return null;
          }
          requestBody = await this.reader.readEvent({
            companyId: input.companyId,
            userId: subscription.ownerUserId,
            eventId: event.id,
            subscriptionId: webhook.id,
          });
        }
        if (!requestBody) return null;
        return {
          deliveryId: delivery.id,
          url: webhook.url,
          secret: webhook.secret,
          headers: parseStoredWebhookHeaders(webhook.headers),
          bodyTemplate: webhook.bodyTemplate,
          requestBody,
        };
      },
      { companyId: input.companyId, readOnly: true, timeout: 30000 },
    );
    const result: WebhookTransportResult = !prepared
      ? {
          success: false,
          statusCode: WEBHOOK_PREFLIGHT_FAILURE_STATUS,
          responseMessage: "Webhook configuration or current record access is unavailable",
        }
      : "pause" in prepared
        ? await this.pauseForOwner(input.companyId, prepared)
        : await this.transport.post(prepared);
    const retryable = result.statusCode === null || result.statusCode >= 500 || RETRYABLE_4XX.has(result.statusCode);
    const nextAttemptAt =
      !result.success && retryable && claim.attempts < MAX_ATTEMPTS
        ? new Date(Date.now() + Math.min(HOUR_MS, FIRST_RETRY_MS * 2 ** (claim.attempts - 1)))
        : null;
    const settled = await this.queue.finishUnscoped({
      companyId: input.companyId,
      deliveryId: input.deliveryId,
      token: claim.token,
      ...result,
      nextAttemptAt,
    });
    if (!settled) return { status: "pending", statusCode: null, responseMessage: "Delivery lease changed" };
    return {
      status: result.success ? "success" : "failed",
      statusCode: result.statusCode,
      responseMessage: result.responseMessage,
      ...(nextAttemptAt ? { nextAttemptAt: nextAttemptAt.toISOString() } : {}),
    };
  }

  private async pauseForOwner(companyId: string, owner: OwnerPause): Promise<WebhookTransportResult> {
    await runInTransaction(
      () => this.owners.pause(companyId, [{ id: owner.webhookId, ownerUserId: owner.ownerUserId }], owner.pause),
      { companyId },
    );
    return {
      success: false,
      statusCode: WEBHOOK_PREFLIGHT_FAILURE_STATUS,
      responseMessage: WEBHOOK_OWNER_PAUSE_MESSAGES[owner.pause],
    };
  }
}
