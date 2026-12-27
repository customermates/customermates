import type { Subscription } from "@/generated/prisma";

export abstract class SubscriptionMoveRepo {
  abstract findCompanyOrThrow(): Promise<{ name: string | null }>;
  abstract getSubscriptionOrThrowUnscoped(companyId: string): Promise<Subscription>;
}
