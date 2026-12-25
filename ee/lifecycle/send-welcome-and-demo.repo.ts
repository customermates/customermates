import type { User } from "@/generated/prisma";

export abstract class SendWelcomeAndDemoRepo {
  abstract findProspectUsers(): Promise<User[]>;
  abstract claimWelcomeEmailForLoginUnscoped(args: {
    email: string;
    userIds: string[];
    sentAt: Date;
  }): Promise<boolean>;
  abstract releaseWelcomeEmailClaimUnscoped(args: { userIds: string[]; sentAt: Date }): Promise<void>;
}
