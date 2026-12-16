import type { EventLog, Webhook } from "@/generated/prisma";
import type { WebhookAdmissionRepo } from "./webhook-admission.repo";
import type { WebhookOwnerPauseRepo } from "./webhook-owner-access";
import type { WebhookOwnerPauseReason } from "./webhook.schema";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";

export class PrismaWebhookAdmissionRepo
  extends TenantRepository
  implements WebhookAdmissionRepo, WebhookOwnerPauseRepo
{
  @BypassTenantGuard
  findEventWebhooksUnscoped(event: Pick<EventLog, "companyId" | "kind">, ids?: string[]): Promise<Webhook[]> {
    return this.prisma.webhook.findMany({
      where: {
        companyId: event.companyId,
        ...(ids ? { id: { in: ids } } : {}),
        enabled: true,
        events: { has: event.kind },
      },
    });
  }

  @BypassTenantGuard
  findEnabledWebhookOwnersUnscoped(companyId: string) {
    return this.prisma.webhook.findMany({
      where: { companyId, enabled: true },
      select: { id: true, ownerUserId: true, events: true },
    });
  }

  @BypassTenantGuard
  async pauseForOwnerUnscoped(companyId: string, ids: string[], reason: WebhookOwnerPauseReason) {
    if (!ids.length) return [];
    const enabled = await this.prisma.webhook.findMany({
      where: { companyId, id: { in: ids }, enabled: true },
      select: { id: true },
    });
    const paused = enabled.map((webhook) => webhook.id);
    if (!paused.length) return [];
    await this.prisma.webhook.updateMany({
      where: { companyId, id: { in: paused } },
      data: { enabled: false, pausedReason: reason },
    });
    await this.prisma.recordEventSubscription.updateMany({
      where: { companyId, id: { in: paused }, kind: "webhook", enabled: true },
      data: { enabled: false, revision: { increment: 1 } },
    });
    return paused;
  }
}
