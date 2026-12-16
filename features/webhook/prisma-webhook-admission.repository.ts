import type { EventLog, Webhook } from "@/generated/prisma";
import type { WebhookAdmissionRepo } from "./webhook-admission.repo";
import type { CheckedWebhookOwner, WebhookOwnerPauseRepo, WebhookOwnerState } from "./webhook-owner-access";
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
  async findEnabledWebhookOwnersUnscoped(companyId: string): Promise<WebhookOwnerState[]> {
    const webhooks = await this.prisma.webhook.findMany({
      where: { companyId, enabled: true },
      select: { id: true, ownerUserId: true, events: true },
    });
    const subscriptions = webhooks.length
      ? await this.prisma.recordEventSubscription.findMany({
          where: { companyId, kind: "webhook", id: { in: webhooks.map((webhook) => webhook.id) } },
          select: { id: true, ownerUserId: true },
        })
      : [];
    const recordOwners = new Map(subscriptions.map((subscription) => [subscription.id, subscription.ownerUserId]));
    return webhooks.map((webhook) => ({ ...webhook, recordOwnerUserId: recordOwners.get(webhook.id) ?? null }));
  }

  @BypassTenantGuard
  async pauseForOwnerUnscoped(companyId: string, webhooks: CheckedWebhookOwner[], reason: WebhookOwnerPauseReason) {
    if (!webhooks.length) return [];
    // Only while the webhook still has the owner that was checked: a takeover in between keeps it running.
    const stillOwned = webhooks.map((webhook) => ({ id: webhook.id, ownerUserId: webhook.ownerUserId }));
    const enabled = await this.prisma.webhook.findMany({
      where: { companyId, enabled: true, OR: stillOwned },
      select: { id: true },
    });
    const paused = enabled.map((webhook) => webhook.id);
    if (!paused.length) return [];
    await this.prisma.webhook.updateMany({
      where: { companyId, id: { in: paused }, enabled: true, OR: stillOwned },
      data: { enabled: false, pausedReason: reason },
    });
    await this.prisma.recordEventSubscription.updateMany({
      where: { companyId, id: { in: paused }, kind: "webhook", enabled: true },
      data: { enabled: false, revision: { increment: 1 } },
    });
    return paused;
  }
}
