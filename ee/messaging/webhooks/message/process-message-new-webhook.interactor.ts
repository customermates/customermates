import { z } from "zod";

import { ConnectedAccountStatus } from "@/generated/prisma";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Enforce } from "@/core/decorators/enforce.decorator";

import type { FindAccountByUnipileIdUnscopedRepo } from "../../persistence/find-account-by-unipile-id-unscoped.repo";
import type { MessagingIngestRepo } from "../../ingest/messaging-ingest.repo";
import type { ProviderAvatars } from "../../ingest/inbound-avatar";
import type { EventService } from "@/features/event/event.service";

import { DomainEvent } from "@/features/event/domain-events";
import { synchronizeInboundAvatar } from "../../ingest/inbound-avatar";
import { isExcludedChatId, normalizeChatMessage } from "../../chat-normalize";
import { UnipileMessageSchema } from "../../unipile.schema";
import { UnmappableWebhookPayloadError } from "@/core/errors/unmappable-webhook-payload-error";

const Schema = z.object({
  type: z.enum(["message.new", "message.update"]),
  account_id: z.string(),
  connectedAccountId: z.uuid().optional(),
  receivedAt: z.date().optional(),
  payload: UnipileMessageSchema,
});
type Payload = z.infer<typeof Schema>;

@SystemInteractor
export class ProcessMessageNewWebhookInteractor {
  constructor(
    private ingest: MessagingIngestRepo,
    private accountRepo: FindAccountByUnipileIdUnscopedRepo,
    private eventService: EventService,
    private avatars: ProviderAvatars,
  ) {}

  @Enforce(Schema)
  async invoke(envelope: Payload): Promise<void> {
    const account = await this.accountRepo.findAccountByUnipileIdUnscoped(
      envelope.account_id,
      envelope.connectedAccountId,
    );
    if (!account || account.status === ConnectedAccountStatus.deleted) return;

    const message = normalizeChatMessage(envelope.payload, account.provider);
    if (!message) {
      if (isExcludedChatId(envelope.payload.chat_id)) return;

      throw new UnmappableWebhookPayloadError(envelope.payload.id || null);
    }

    const result = await this.ingest.ingestMessageUnscoped({
      companyId: account.companyId,
      connectedAccountId: account.id,
      message,
      backfill: false,
    });
    await synchronizeInboundAvatar(this.avatars, account.companyId, result);
    if (result.isEcho || result.isDuplicate) return;

    const storedBeforeThisWebhook =
      envelope.type === "message.new" &&
      envelope.receivedAt !== undefined &&
      result.message.createdAt < envelope.receivedAt;
    if (storedBeforeThisWebhook) return;

    await this.eventService.publish(
      envelope.type === "message.update"
        ? DomainEvent.MESSAGING_MESSAGE_UPDATED
        : DomainEvent.MESSAGING_MESSAGE_RECEIVED,
      {
        entityId: result.message.id,
        payload: {
          connectedAccountId: account.id,
          provider: account.provider,
          providerMessageId: result.message.unipileMessageId,
          threadId: result.message.messagingThreadId,
        },
      },
      { systemCompanyId: account.companyId },
    );
  }
}
