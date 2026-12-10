import { z } from "zod";

import { ConnectedAccountStatus } from "@/generated/prisma";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Enforce } from "@/core/decorators/enforce.decorator";

import type { FindAccountByUnipileIdUnscopedRepo } from "../../persistence/find-account-by-unipile-id-unscoped.repo";
import type { MessagingIngestRepo } from "../../ingest/messaging-ingest.repo";
import type { ProviderAvatars } from "../../ingest/inbound-avatar";
import type { EventService } from "@/features/event/event.service";

import type { MessagingService } from "../../messaging.service";

import { DomainEvent } from "@/features/event/domain-events";
import { synchronizeInboundAvatar } from "../../ingest/inbound-avatar";
import { buildEmailMessage } from "../../unipile.mappers";
import { UnipileEmailSchema, type UnipileEmail } from "../../unipile.schema";
import { isUnipileTransientError } from "../../messaging.service";
import { UnipileRequestError } from "../../unipile-request-error";
import { UnmappableWebhookPayloadError } from "@/core/errors/app-errors";

export const EMAIL_BODY_FETCH_TIMEOUT_MS = 15_000;

type EmailSource = Pick<MessagingService, "getEmail">;

function hasBody(email: UnipileEmail): boolean {
  return Boolean(email.body?.trim());
}

function isWorthRetrying(err: unknown): boolean {
  return (err instanceof UnipileRequestError && err.status === 429) || isUnipileTransientError(err);
}

const Schema = z.object({
  type: z.enum(["email.new", "email.new.bounce"]),
  account_id: z.string(),
  connectedAccountId: z.uuid().optional(),
  payload: z.looseObject({ email: z.unknown().optional() }),
  receivedAt: z.date().optional(),
});
type Payload = z.infer<typeof Schema>;

@SystemInteractor
export class ProcessEmailNewWebhookInteractor {
  constructor(
    private ingest: MessagingIngestRepo,
    private accountRepo: FindAccountByUnipileIdUnscopedRepo,
    private eventService: EventService,
    private avatars: ProviderAvatars,
    private emails: EmailSource | null = null,
  ) {}

  @Enforce(Schema)
  async invoke(envelope: Payload): Promise<void> {
    const parsedEmail = UnipileEmailSchema.safeParse(envelope.payload.email ?? envelope.payload);
    if (!parsedEmail.success) {
      if (envelope.type === "email.new.bounce") throw new UnmappableWebhookPayloadError(null);
      throw parsedEmail.error;
    }

    const account = await this.accountRepo.findAccountByUnipileIdUnscoped(
      envelope.account_id,
      envelope.connectedAccountId,
    );
    if (!account || account.status === ConnectedAccountStatus.deleted) return;

    const email = await this.withFullBody(envelope, parsedEmail.data);

    const message = buildEmailMessage(email, {
      provider: account.provider,
      emailAddress: account.emailAddress,
      sentFolderIds: account.sentFolderIds,
    });
    if (!message) throw new UnmappableWebhookPayloadError(email.id || null);

    const result = await this.ingest.ingestMessageUnscoped({
      companyId: account.companyId,
      connectedAccountId: account.id,
      message,
      backfill: false,
    });
    await synchronizeInboundAvatar(this.avatars, account.companyId, result);
    if (result.isEcho || result.isDuplicate) return;

    const storedBeforeThisWebhook = envelope.receivedAt !== undefined && result.message.createdAt < envelope.receivedAt;
    if (storedBeforeThisWebhook) return;

    await this.eventService.publish(
      DomainEvent.MESSAGING_EMAIL_RECEIVED,
      {
        entityId: result.message.id,
        payload: {
          connectedAccountId: account.id,
          provider: account.provider,
          providerMessageId: email.id,
          threadId: result.message.messagingThreadId,
        },
      },
      { systemCompanyId: account.companyId },
    );
  }

  // Some providers announce a new email before its body is synced: the webhook then carries only the
  // headers and the snippet. Storing that copy would announce the email with its preview alone, and a
  // later delivery never adds the body to a stored email. The full email is read first; a provider
  // that is briefly unavailable defers the webhook, so nothing is stored or announced until it answers.
  private async withFullBody(envelope: Payload, email: UnipileEmail): Promise<UnipileEmail> {
    if (envelope.type !== "email.new" || !email.id || hasBody(email) || !this.emails) return email;

    let raw: unknown;
    try {
      raw = await this.emails.getEmail({
        accountId: envelope.account_id,
        emailId: email.id,
        timeoutMs: EMAIL_BODY_FETCH_TIMEOUT_MS,
      });
    } catch (err) {
      if (isWorthRetrying(err)) throw err;
      return email;
    }

    const fetched = UnipileEmailSchema.safeParse(raw);
    if (!fetched.success || fetched.data.id !== email.id) return email;

    return {
      ...email,
      ...fetched.data,
      folders: fetched.data.folders?.length ? fetched.data.folders : email.folders,
    };
  }
}
