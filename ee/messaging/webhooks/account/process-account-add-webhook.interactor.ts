import { z } from "zod";

import { ConnectedAccountStatus, Status } from "@/generated/prisma";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Enforce } from "@/core/decorators/enforce.decorator";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { EventService } from "@/features/event/event.service";

import type { MessagingService } from "../../messaging.service";

import { DomainEvent } from "@/features/event/domain-events";
import { isEmailProvider } from "@/features/records/record-identity-provider";
import { verifyHostedAuthState } from "../../webhook-signature";
import { mapUnipileProvider } from "../../unipile.mappers";
import { deriveAccountConnection } from "../../account-connection";
import type { AccountWebhookRepo } from "./account-webhook.repo";
import type { WebhookUserRepo } from "./webhook-user.repo";
import type { OnboardingFunnelRepo } from "@/features/onboarding-funnel/onboarding-funnel.repo";

const Schema = z.object({
  type: z.literal("account.add"),
  account_id: z.string(),
  state: z.string().nullish(),
  payload: z.looseObject({ state: z.string().nullish() }).nullish(),
  onlyIfMissing: z.boolean().optional(),
});
type Payload = z.infer<typeof Schema>;

@SystemInteractor
export class ProcessAccountAddWebhookInteractor {
  constructor(
    private messagingService: MessagingService,
    private accountRepo: AccountWebhookRepo,
    private userRepo: WebhookUserRepo,
    private backgroundTaskService: BackgroundTaskService,
    private eventService: EventService,
    private funnel: Pick<OnboardingFunnelRepo, "recordFunnelEventUnscoped">,
  ) {}

  @Enforce(Schema)
  async invoke(envelope: Payload): Promise<void> {
    const userId = verifyHostedAuthState(envelope.state ?? envelope.payload?.state ?? null);
    if (!userId && envelope.onlyIfMissing) return;
    if (!userId) throw new Error("account.add webhook: missing or invalid hosted-auth state");

    const user = await this.userRepo.findUserByIdOrThrowUnscoped(userId);
    if (envelope.onlyIfMissing && user.status !== Status.active) return;

    const found = await this.accountRepo.findAccountForCompanyByUnipileIdUnscoped(user.companyId, envelope.account_id);
    if (envelope.onlyIfMissing && found && found.status !== ConnectedAccountStatus.deleted) return;

    const checkedAt = new Date();
    const snapshot = await this.messagingService.getAccount(envelope.account_id);

    const revived =
      found?.status === ConnectedAccountStatus.deleted
        ? await this.accountRepo.reviveDeletedAccountUnscoped(found.id, user.id)
        : null;
    if (found?.status === ConnectedAccountStatus.deleted && !revived) return;
    const existing = revived ? null : found;

    const provider = mapUnipileProvider(snapshot.provider);
    const connection = deriveAccountConnection(snapshot, undefined, existing?.connectionDetails, checkedAt);
    const { status, hasMessaging, hasCalendar } = connection;
    const displayName = snapshot.name ?? null;
    const emailAddress = isEmailProvider(provider) ? (snapshot.name ?? null) : null;

    const connectedAccountId =
      (existing ?? revived)?.id ??
      (
        await this.accountRepo.createAccountUnscoped({
          companyId: user.companyId,
          userId: user.id,
          unipileAccountId: envelope.account_id,
          provider,
          status,
          displayName,
          emailAddress,
          hasMessaging,
          hasCalendar,
        })
      ).id;

    await this.accountRepo.updateAccountUnscoped({
      unipileAccountId: envelope.account_id,
      connectedAccountId,
      ...connection,
      displayName,
      emailAddress,
      provider,
    });

    await this.funnel.recordFunnelEventUnscoped({
      companyId: user.companyId,
      type: "channelConnected",
      occurredAt: new Date(),
    });

    if (!existing) {
      await this.eventService.publish(
        DomainEvent.CONNECTED_ACCOUNT_CREATED,
        {
          entityId: connectedAccountId,
          payload: { provider, displayName, emailAddress },
        },
        { systemCompanyId: user.companyId, systemUserId: user.id },
      );
    }

    await this.backgroundTaskService.dispatch("backfill-connected-account", { connectedAccountId });
  }
}
