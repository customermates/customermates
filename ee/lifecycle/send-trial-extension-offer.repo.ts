import type { LifecycleRecipient } from "./lifecycle-recipient";

export abstract class SendTrialExtensionOfferRepo {
  abstract findUsersWithTrialEndedLast24Hours(): Promise<LifecycleRecipient[]>;
  abstract claimTrialExpiredOfferSent(args: { userId: string; sentAt: Date }): Promise<boolean>;
  abstract releaseTrialExpiredOfferClaimUnscoped(args: { userId: string; sentAt: Date }): Promise<void>;
}
