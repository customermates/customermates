import { MessagingInboundEventSource, type Prisma } from "@/generated/prisma";

import type { RepoArgs } from "@/core/utils/types";
import type { WebhookEventRepo } from "../webhooks/webhook-event.repo";
import type { UnusableProviderItemRepo } from "../ingest/unusable-provider-item.repo";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { DAY_MS } from "@/core/utils/date";
import { WEBHOOK_INBOUND_SOURCE } from "../webhooks/webhook-event.repo";

export class PrismaUnipileWebhookRepo extends TenantRepository implements WebhookEventRepo, UnusableProviderItemRepo {
  @BypassTenantGuard
  async createWebhookEventUnscoped(args: RepoArgs<WebhookEventRepo, "createWebhookEventUnscoped">) {
    const row = await this.prisma.messagingInboundEvent.create({
      data: {
        source: args.source,
        payload: args.payload as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    return row;
  }

  @BypassTenantGuard
  async listConnectedAccountIdsUnscoped(unipileAccountId: string) {
    const rows = await this.prisma.connectedAccount.findMany({
      where: { unipileAccountId },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });

    return rows.map((row) => row.id);
  }

  @BypassTenantGuard
  async findWebhookEventByIdOrThrowUnscoped(id: string) {
    return this.prisma.messagingInboundEvent.findUniqueOrThrow({
      where: { id },
      select: { id: true, payload: true, processed: true, receivedAt: true },
    });
  }

  @BypassTenantGuard
  async markWebhookEventProcessedUnscoped(id: string) {
    await this.prisma.messagingInboundEvent.update({
      where: { id },
      data: { processed: true, processedAt: new Date(), error: null, lastErrorAt: null },
    });
  }

  @BypassTenantGuard
  async markWebhookEventFailedUnscoped(args: RepoArgs<WebhookEventRepo, "markWebhookEventFailedUnscoped">) {
    return this.prisma.messagingInboundEvent.update({
      where: { id: args.id },
      data: {
        processed: args.terminal,
        processedAt: args.terminal ? new Date() : null,
        error: args.error,
        lastErrorAt: new Date(),
        attemptCount: { increment: 1 },
        ...(args.unipileMessageId != null ? { unipileMessageId: args.unipileMessageId } : {}),
      },
      select: { attemptCount: true },
    });
  }

  @BypassTenantGuard
  async countRecentEmailDeletesUnscoped(args: RepoArgs<WebhookEventRepo, "countRecentEmailDeletesUnscoped">) {
    return this.prisma.messagingInboundEvent.count({
      where: {
        source: WEBHOOK_INBOUND_SOURCE,
        receivedAt: { gte: args.since },
        AND: [
          { payload: { path: ["type"], equals: "email.delete" } },
          { payload: { path: ["account_id"], equals: args.unipileAccountId } },
        ],
      },
    });
  }

  @BypassTenantGuard
  async findReprocessableEventIdsUnscoped(args: RepoArgs<WebhookEventRepo, "findReprocessableEventIdsUnscoped">) {
    const rows = await this.prisma.messagingInboundEvent.findMany({
      where: {
        processed: false,
        source: WEBHOOK_INBOUND_SOURCE,
        attemptCount: { lt: args.maxAttempts },
        receivedAt: {
          lte: args.olderThan,
          gte: new Date(Date.now() - args.maxAgeDays * DAY_MS),
        },
      },
      orderBy: { receivedAt: "asc" },
      take: args.limit,
      select: { id: true },
    });

    return rows.map((row) => row.id);
  }

  @BypassTenantGuard
  async pruneInboundEventsUnscoped(args: RepoArgs<WebhookEventRepo, "pruneInboundEventsUnscoped">) {
    const ids: string[] = [];
    for (const source of Object.values(MessagingInboundEventSource)) {
      for (const processed of [true, false]) {
        if (ids.length >= args.limit) break;
        const rows = await this.prisma.messagingInboundEvent.findMany({
          where: { source, processed, receivedAt: { lt: args.before } },
          orderBy: { receivedAt: "asc" },
          take: args.limit - ids.length,
          select: { id: true },
        });
        ids.push(...rows.map((row) => row.id));
      }
    }
    if (ids.length === 0) return 0;

    const { count } = await this.prisma.messagingInboundEvent.deleteMany({ where: { id: { in: ids } } });
    return count;
  }

  @BypassTenantGuard
  async deleteProviderAccountEventsUnscoped(unipileAccountId: string) {
    const { count } = await this.prisma.messagingInboundEvent.deleteMany({
      where: { source: WEBHOOK_INBOUND_SOURCE, payload: { path: ["account_id"], equals: unipileAccountId } },
    });
    return count;
  }

  @BypassTenantGuard
  async deleteCompanyInboundEventsUnscoped(companyId: string): Promise<void> {
    await this.prisma.messagingInboundEvent.deleteMany({ where: { companyId } });
  }

  @BypassTenantGuard
  async recordUnusableItemUnscoped(args: RepoArgs<UnusableProviderItemRepo, "recordUnusableItemUnscoped">) {
    await this.prisma.messagingInboundEvent.create({
      data: {
        source: "backfill",
        companyId: args.companyId,
        connectedAccountId: args.connectedAccountId,
        payload: args.payload as Prisma.InputJsonValue,
        unipileMessageId: args.unipileMessageId ?? null,
        processed: false,
      },
    });
  }
}
