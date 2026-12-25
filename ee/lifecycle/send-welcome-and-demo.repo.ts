import type { User } from "@/generated/prisma";

export type WelcomeRecipient = User & { company: { slug: string } };

export abstract class SendWelcomeAndDemoRepo {
  abstract findProspectUsers(scope?: { userId?: string }): Promise<WelcomeRecipient[]>;
  abstract claimWelcomeEmailForLoginUnscoped(args: {
    email: string;
    userIds: string[];
    sentAt: Date;
  }): Promise<boolean>;
  abstract releaseWelcomeEmailClaimUnscoped(args: { userIds: string[]; sentAt: Date }): Promise<void>;
}
