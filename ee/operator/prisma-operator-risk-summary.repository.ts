import type { OperatorRiskSummaryDto } from "./operator-lists.schema";
import type { GetOperatorRiskSummaryRepo } from "./get/get-operator-risk-summary.repo";

import { ConversionEventType, SubscriptionStatus as SubscriptionStatusEnum } from "@/generated/prisma";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { DAY_MS } from "@/core/utils/date";

export class PrismaOperatorRiskSummaryRepo extends TenantRepository implements GetOperatorRiskSummaryRepo {
  @BypassTenantGuard
  async getRiskSummaryUnscoped(now = new Date()): Promise<OperatorRiskSummaryDto> {
    const sevenDaysAhead = new Date(now.getTime() + 7 * DAY_MS);
    const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);

    const [
      pastDue,
      unpaid,
      expired,
      trialsEnding,
      activeUsers,
      newWorkspaces,
      newUsers,
      attributedWorkspaces,
      attributedPaidWorkspaces,
    ] = await Promise.all([
      this.prisma.subscription.count({ where: { status: SubscriptionStatusEnum.pastDue } }),
      this.prisma.subscription.count({ where: { status: SubscriptionStatusEnum.unPaid } }),
      this.prisma.subscription.count({ where: { status: SubscriptionStatusEnum.expired } }),
      this.prisma.subscription.count({
        where: { status: SubscriptionStatusEnum.trial, trialEndDate: { gte: now, lte: sevenDaysAhead } },
      }),
      this.prisma.user.groupBy({ by: ["email"], where: { lastActiveAt: { gte: sevenDaysAgo } } }),
      this.prisma.company.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
      this.prisma.user.groupBy({
        by: ["email"],
        _min: { createdAt: true },
        having: { createdAt: { _min: { gte: thirtyDaysAgo } } },
      }),
      this.prisma.company.count({ where: { adAttributions: { some: {} } } }),
      this.prisma.company.count({
        where: { adAttributions: { some: {} }, conversionEvents: { some: { type: ConversionEventType.paid } } },
      }),
    ]);

    return {
      subscriptionsPastDue: pastDue,
      subscriptionsUnpaid: unpaid,
      subscriptionsExpired: expired,
      trialsEndingWithinSevenDays: trialsEnding,
      activeUsersLastSevenDays: activeUsers.length,
      newWorkspacesLastThirtyDays: newWorkspaces,
      newUsersLastThirtyDays: newUsers.length,
      attributedWorkspaces,
      attributedPaidWorkspaces,
    };
  }
}
