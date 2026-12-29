import type { PublicLinkSettingsRepo } from "@/features/public-link/public-link-settings.repo";
import type { WorkspaceSetup } from "@/features/user/register/register-user-company.repo";
import type { PlanInviteRepo } from "@/ee/subscription/plan-invite.repo";
import type { RegistrationSignupSource } from "@/features/acquisition/signup-source";
import type { RepoArgs } from "@/core/utils/types";
import type { CreateAuthLinkSubscriptionRepo } from "@/ee/messaging/connect/create-auth-link-subscription.repo";
import type { UpsertRoutineSubscriptionRepo } from "@/ee/routines/upsert-routine-subscription.repo";
import type { AbandonCheckoutRepo } from "@/ee/subscription/abandon-checkout.repo";
import type { CreateCheckoutSessionRepo } from "@/ee/subscription/create-checkout-session.repo";
import type { EntitlementSubscriptionRepo } from "@/ee/subscription/entitlement-subscription.repo";
import type { WorkspacePlanRepo } from "@/ee/subscription/workspace-plan.repo";
import type { GetBillingPortalUrlRepo } from "@/ee/subscription/get-billing-portal-url.repo";
import type { GetSubscriptionRepo } from "@/ee/subscription/get-subscription.repo";
import type { RefreshSubscriptionRepo } from "@/ee/subscription/refresh-subscription.repo";
import type { SubscriptionRepo } from "@/ee/subscription/subscription.repo";
import type { ProcessLemonSqueezyWebhookRepo } from "@/ee/subscription/process-lemon-squeezy-webhook.repo";
import type { BillingUsageRepo } from "@/features/billing-usage/billing-usage.repo";
import type { RouteGuardCompanyRepo } from "@/features/auth/route-guard-company.repo";
import type { InviteTokenValidationRepo } from "@/features/company/invite-token-validation.repo";
import type { SubscriptionMoveRepo } from "@/features/legal/subscription-move.repo";
import type { RecordAgentFirstCallRepo } from "@/features/onboarding-funnel/record-agent-first-call.repo";
import type { DiscoveryAnswerRepo, DiscoveryAnswerWrite } from "@/features/onboarding-funnel/discovery-answer.repo";
import type { RegisterUserCompanyRepo } from "@/features/user/register/register-user-company.repo";
import type { AdminUpdateUserSubscriptionRepo } from "@/features/user/upsert/admin-update-user-subscription.repo";
import type { GetCompanyRepo } from "./get-company.repo";
import type { RenameWorkspaceRepo } from "@/features/workspace/rename-workspace.repo";
import type { UpdateWorkspaceSlugRepo } from "@/features/workspace/update-workspace-slug.repo";
import type { WorkspaceDeletionRepo } from "@/features/workspace/workspace-deletion.repo";
import type { GetOrCreateInviteTokenRepo } from "./get-or-create-invite-token.repo";
import type { WorkspaceSlugRepo } from "@/features/workspace/workspace-slug.repo";

import { activePublicLinkWhere } from "@/features/public-link/active-public-link";
import { ConversionEventType, SubscriptionStatus, type Prisma, type Subscription } from "@/generated/prisma";

import { CLOUD_TRIAL } from "@/core/commercial/plan-catalog";
import { workspaceDeletionMarkerCutoff } from "@/features/workspace/workspace-deletion-marker";
import { claimWorkspaceSlug } from "@/features/workspace/workspace-slug";
import { env } from "@/env";
import { effectivePlanId } from "@/ee/subscription/entitlements";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { strandsLastPlatformOperator } from "@/features/user/platform-operator-logins";

import { WORKFLOW_RUN_CHILD_TABLES } from "./workflow-run-tables";

export class PrismaCompanyRepo
  extends TenantRepository
  implements
    GetCompanyRepo,
    RenameWorkspaceRepo,
    PublicLinkSettingsRepo,
    UpdateWorkspaceSlugRepo,
    GetOrCreateInviteTokenRepo,
    InviteTokenValidationRepo,
    SubscriptionRepo,
    ProcessLemonSqueezyWebhookRepo,
    GetSubscriptionRepo,
    RefreshSubscriptionRepo,
    CreateCheckoutSessionRepo,
    AbandonCheckoutRepo,
    GetBillingPortalUrlRepo,
    AdminUpdateUserSubscriptionRepo,
    RouteGuardCompanyRepo,
    SubscriptionMoveRepo,
    EntitlementSubscriptionRepo,
    WorkspacePlanRepo,
    CreateAuthLinkSubscriptionRepo,
    UpsertRoutineSubscriptionRepo,
    RegisterUserCompanyRepo,
    RecordAgentFirstCallRepo,
    DiscoveryAnswerRepo,
    WorkspaceDeletionRepo,
    WorkspaceSlugRepo,
    PlanInviteRepo
{
  constructor(private readonly billingUsage: BillingUsageRepo) {
    super();
  }

  async findCompanyOrThrow() {
    const { companyId } = this.user;
    return await this.prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    });
  }

  async renameCompany(name: string) {
    const { companyId } = this.user;
    await this.prisma.company.update({
      where: { id: companyId },
      data: { name },
    });
  }

  async publicLinksAllowedForCompany() {
    const company = await this.prisma.company.findUnique({
      where: { id: this.user.companyId },
      select: { allowPublicLinks: true },
    });
    return company?.allowPublicLinks === true;
  }

  async setPublicLinksAllowed(allowed: boolean) {
    await this.prisma.company.update({ where: { id: this.user.companyId }, data: { allowPublicLinks: allowed } });
  }

  countActivePublicLinks() {
    return this.prisma.publicViewLink.count({
      where: { companyId: this.user.companyId, ...activePublicLinkWhere(), view: { deletedAt: null } },
    });
  }

  async updateCompanySlug(slug: string) {
    const { companyId } = this.user;
    try {
      await this.prisma.company.updateMany({ where: { id: companyId }, data: { slug } });
      return "updated" as const;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "P2002") return "taken" as const;
      throw error;
    }
  }

  @Transaction
  async createInviteToken(data: RepoArgs<GetOrCreateInviteTokenRepo, "createInviteToken">) {
    const { id, companyId } = this.user;

    return await this.prisma.inviteToken.create({
      data: {
        token: data.token,
        companyId,
        createdById: id,
        expiresAt: data.expiresAt,
      },
    });
  }

  async findUnexpiredToken() {
    const { companyId } = this.user;

    return await this.prisma.inviteToken.findFirst({
      where: {
        companyId,
        expiresAt: { gt: new Date() },
      },
      orderBy: {
        expiresAt: "desc",
      },
    });
  }

  @BypassTenantGuard
  async findWorkspaceSlugUnscoped(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { slug: true } });
    return company?.slug ?? null;
  }

  @BypassTenantGuard
  async findTokenUnscoped(token: string) {
    return this.prisma.inviteToken.findUnique({
      where: { token },
      select: {
        companyId: true,
        company: { select: { name: true } },
        expiresAt: true,
        createdBy: { select: { email: true, firstName: true, lastName: true } },
      },
    });
  }

  @BypassTenantGuard
  async withSubscriptionCompanyLockUnscoped<T>(companyId: string, fn: () => Promise<T>) {
    return this.withCompanyTransaction(companyId, fn);
  }

  @BypassTenantGuard
  async writeSubscriptionUnscoped(data: RepoArgs<SubscriptionRepo, "writeSubscriptionUnscoped">) {
    const { companyId, expectedLemonSqueezyId, ...fields } = data;

    return await this.withCompanyTransaction(companyId, async () => {
      const { count } = await this.prisma.subscription.updateMany({
        where: {
          companyId,
          lemonSqueezyId: expectedLemonSqueezyId,
          company: this.notDeletingWhere(),
        },
        data: fields,
      });
      if (count === 0) return false;

      if (fields.status !== SubscriptionStatus.active) return true;

      const attributed = await this.prisma.adAttribution.count({
        where: { companyId },
      });
      if (attributed === 0) return true;

      await this.prisma.conversionEvent.createMany({
        data: [{ companyId, type: ConversionEventType.paid, occurredAt: new Date() }],
        skipDuplicates: true,
      });
      return true;
    });
  }

  @BypassTenantGuard
  async findWorkspaceBillingUnscoped(companyId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
      select: this.workspaceBillingSelect,
    });

    return subscription ? this.workspaceBilling(subscription) : null;
  }

  @BypassTenantGuard
  async findWorkspaceBillingBySubscriptionIdUnscoped(subscriptionId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { lemonSqueezyId: subscriptionId },
      select: this.workspaceBillingSelect,
    });

    return subscription ? this.workspaceBilling(subscription) : null;
  }

  private get workspaceBillingSelect() {
    return {
      companyId: true,
      status: true,
      plan: true,
      lemonSqueezyId: true,
      currentPeriodEnd: true,
      company: { select: { name: true, deletingAt: true } },
    } satisfies Prisma.SubscriptionSelect;
  }

  private workspaceBilling({
    company,
    ...subscription
  }: Prisma.SubscriptionGetPayload<{ select: PrismaCompanyRepo["workspaceBillingSelect"] }>) {
    return { ...subscription, name: company.name, deletingAt: company.deletingAt };
  }

  async getSubscriptionOrThrow() {
    return this.prisma.subscription.findUniqueOrThrow({
      where: { companyId: this.companyId },
    });
  }

  async claimCheckoutStart(args: RepoArgs<CreateCheckoutSessionRepo, "claimCheckoutStart">) {
    const { startedAt, pendingSince, lemonSqueezyId, email } = args;
    const { companyId } = this;

    return await this.withCompanyTransaction(companyId, async () => {
      const deleting = await this.prisma.company.count({ where: { id: companyId, NOT: this.notDeletingWhere() } });
      if (deleting > 0) return "deleting" as const;

      const { count } = await this.prisma.subscription.updateMany({
        where: {
          companyId,
          lemonSqueezyId,
          OR: [{ checkoutStartedAt: null }, { checkoutStartedAt: { lte: pendingSince } }],
        },
        data: { checkoutStartedAt: startedAt, checkoutEmail: email },
      });

      return count === 1 ? ("claimed" as const) : ("pending" as const);
    });
  }

  private notDeletingWhere(): Prisma.CompanyWhereInput {
    return { OR: [{ deletingAt: null }, { deletingAt: { lte: workspaceDeletionMarkerCutoff() } }] };
  }

  async releaseCheckoutStart(args: RepoArgs<CreateCheckoutSessionRepo, "releaseCheckoutStart">) {
    await this.prisma.subscription.updateMany({
      where: { companyId: this.companyId, checkoutStartedAt: args.startedAt },
      data: { checkoutStartedAt: args.previous },
    });
  }

  async clearCheckoutStart() {
    await this.prisma.subscription.updateMany({
      where: { companyId: this.companyId, checkoutStartedAt: { not: null } },
      data: { checkoutStartedAt: null },
    });
  }

  async findSubscription() {
    return this.prisma.subscription.findUnique({
      where: { companyId: this.companyId },
      select: { status: true, trialEndDate: true, plan: true, currentPeriodEnd: true },
    });
  }

  async findFileStoragePlan() {
    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId: this.companyId },
      select: { plan: true, status: true, trialEndDate: true, enterpriseFileStorageBytesPerUser: true },
    });
    if (!subscription) return null;
    const bytes = subscription.enterpriseFileStorageBytesPerUser;
    return {
      plan: env.APP_MODE === "cloud" ? effectivePlanId(subscription) : subscription.plan,
      enterpriseFileStorageBytesPerUser: bytes === null ? null : Number(bytes),
    };
  }

  @BypassTenantGuard
  async findWorkspacePlanUnscoped(companyId: string) {
    return this.prisma.subscription.findUnique({
      where: { companyId },
      select: {
        status: true,
        plan: true,
        lemonSqueezyId: true,
        trialEndDate: true,
        currentPeriodEnd: true,
      },
    });
  }

  @BypassTenantGuard
  async getSubscriptionOrThrowUnscoped(companyId: string) {
    const subscription = await this.prisma.subscription.findUniqueOrThrow({
      where: { companyId },
    });

    return subscription;
  }

  @BypassTenantGuard
  async correctSubscriptionSnapshotUnscoped(
    companyId: string,
    next: Pick<Subscription, "plan" | "status" | "quantity">,
  ): Promise<void> {
    await this.prisma.subscription.update({ where: { companyId }, data: next });
  }

  @BypassTenantGuard
  async setEnterpriseAgentCreditsUnscoped(companyId: string, creditsPerUser: number | null): Promise<void> {
    await this.prisma.subscription.update({
      where: { companyId },
      data: { enterpriseAgentCreditsPerUser: creditsPerUser },
    });
  }

  @BypassTenantGuard
  async setEnterpriseFileStorageUnscoped(companyId: string, bytesPerUser: number | null): Promise<void> {
    await this.prisma.subscription.update({
      where: { companyId },
      data: { enterpriseFileStorageBytesPerUser: bytesPerUser === null ? null : BigInt(bytesPerUser) },
    });
  }

  @BypassTenantGuard
  async setSubscriptionTermsUnscoped(
    companyId: string,
    terms: {
      trialEndDate: Date | null;
      lemonSqueezyId: string | null;
      status?: SubscriptionStatus;
    },
  ): Promise<void> {
    await this.prisma.subscription.update({
      where: { companyId },
      data: {
        trialEndDate: terms.trialEndDate,
        lemonSqueezyId: terms.lemonSqueezyId,
        ...(terms.lemonSqueezyId === null ? { lemonSqueezyVariantId: null } : {}),
        ...(terms.status ? { status: terms.status } : {}),
      },
    });
  }

  @BypassTenantGuard
  async setWorkspaceTagsUnscoped(companyId: string, tags: string[]): Promise<void> {
    await this.prisma.company.update({
      where: { id: companyId },
      data: { tags },
    });
  }

  @BypassTenantGuard
  async deleteInviteTokensUnscoped(companyId: string): Promise<number> {
    const { count } = await this.prisma.inviteToken.deleteMany({ where: { companyId } });
    return count;
  }

  @BypassTenantGuard
  async deleteInviteTokensByCreatorsUnscoped(creatorIds: string[]): Promise<void> {
    await this.prisma.inviteToken.deleteMany({
      where: { createdById: { in: creatorIds } },
    });
  }

  @BypassTenantGuard
  async deleteCompanyUnscoped(companyId: string): Promise<void> {
    await this.billingUsage.recordWorkspaceDeleted(companyId, "deleted");
    await this.prisma.company.delete({ where: { id: companyId } });
  }

  @BypassTenantGuard
  async findDeletionSubjectUnscoped(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        name: true,
        createdByAuthUserId: true,
        deletingAt: true,
        subscription: {
          select: {
            status: true,
            plan: true,
            lemonSqueezyId: true,
            currentPeriodEnd: true,
            checkoutStartedAt: true,
            checkoutEmail: true,
          },
        },
        users: {
          where: { role: { isSystemRole: true } },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { email: true },
        },
      },
    });
    if (!company) return null;

    return {
      name: company.name,
      createdByAuthUserId: company.createdByAuthUserId,
      deletingAt: company.deletingAt,
      earliestAdminEmail: company.users[0]?.email ?? null,
      strandsLastPlatformOperator: await strandsLastPlatformOperator(this.prisma, { companyId }),
      subscription: company.subscription,
    };
  }

  @BypassTenantGuard
  async markDeletingUnscoped(companyId: string, at: Date): Promise<void> {
    await this.prisma.company.update({ where: { id: companyId }, data: { deletingAt: at } });
  }

  @BypassTenantGuard
  async clearDeletingUnscoped(companyId: string, at: Date): Promise<void> {
    await this.prisma.company.updateMany({ where: { id: companyId, deletingAt: at }, data: { deletingAt: null } });
  }

  @BypassTenantGuard
  async deleteWorkflowRunsUnscoped(companyId: string): Promise<number> {
    const [workflowSchema] = await this.prisma.$queryRaw<Array<{ installed: boolean }>>`
      SELECT to_regclass('workflow.workflow_runs') IS NOT NULL AS installed
    `;
    if (!workflowSchema?.installed) return 0;

    const workflowRuns = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "workflow"."workflow_runs"
      WHERE "input"->>'companyId' = ${companyId}
         OR "input"->'tenant'->>'companyId' = ${companyId}
    `;
    const workflowRunIds = workflowRuns.map((run) => run.id);
    if (workflowRunIds.length === 0) return 0;

    for (const table of WORKFLOW_RUN_CHILD_TABLES) {
      const [child] = await this.prisma.$queryRaw<Array<{ installed: boolean }>>`
        SELECT to_regclass(${`workflow.${table}`}) IS NOT NULL AS installed
      `;
      if (!child?.installed) continue;
      await this.prisma.$executeRawUnsafe(
        `DELETE FROM "workflow"."${table}" WHERE "run_id" = ANY($1::text[])`,
        workflowRunIds,
      );
    }
    await this.prisma.$executeRaw`
      DELETE FROM "workflow"."workflow_runs" WHERE "id" = ANY(${workflowRunIds}::text[])
    `;
    return workflowRunIds.length;
  }

  async createRegisteredCompany(setup: WorkspaceSetup = {}) {
    const company = { id: crypto.randomUUID() };
    await claimWorkspaceSlug(setup.name, async (slug) => {
      const { count } = await this.prisma.company.createMany({
        data: [
          {
            id: company.id,
            name: setup.name ?? null,
            slug,
            createdByAuthUserId: setup.createdByAuthUserId ?? null,
            signupTemplate: setup.signupTemplate ?? null,
            signupLastPage: setup.signupLastPage ?? null,
            ...(setup.signupCampaign ? { signupCampaign: setup.signupCampaign } : {}),
            teamSize: setup.teamSize ?? null,
          },
        ],
        skipDuplicates: true,
      });
      return count === 1;
    });
    await this.billingUsage.recordWorkspaceCreated(company.id);

    const trialEndDate = new Date();
    trialEndDate.setDate(trialEndDate.getDate() + CLOUD_TRIAL.days);

    await this.prisma.subscription.create({
      data:
        env.APP_MODE === "self-hosted"
          ? {
              companyId: company.id,
              status: SubscriptionStatus.active,
              trialEndDate: null,
              agentCreditAnchorAt: new Date(),
            }
          : setup.trial === false
            ? {
                companyId: company.id,
                status: SubscriptionStatus.expired,
                plan: CLOUD_TRIAL.plan,
                trialEndDate: null,
                agentCreditAnchorAt: new Date(),
              }
            : {
                companyId: company.id,
                status: SubscriptionStatus.trial,
                plan: CLOUD_TRIAL.plan,
                trialEndDate,
                agentCreditAnchorAt: new Date(),
              },
    });

    return company.id;
  }

  async recordSignupConversion(companyId: string, occurredAt: Date) {
    await this.prisma.conversionEvent.create({
      data: { companyId, type: ConversionEventType.signup, occurredAt },
    });
  }

  async recordSignupSource(companyId: string, source: RegistrationSignupSource) {
    await this.prisma.companySignupSource.createMany({ data: [{ companyId, ...source }], skipDuplicates: true });
  }

  async recordAgentFirstCall() {
    const { count } = await this.prisma.company.updateMany({
      where: { id: this.user.companyId, agentFirstCallAt: null },
      data: { agentFirstCallAt: new Date() },
    });
    return count === 1;
  }

  async recordAgentCall(staleBefore: Date) {
    await this.prisma.company.updateMany({
      where: {
        id: this.user.companyId,
        OR: [{ agentLastCallAt: null }, { agentLastCallAt: { lt: staleBefore } }],
      },
      data: { agentLastCallAt: new Date() },
    });
  }

  async recordDiscoveryAnswer({ userId, choice, detail }: DiscoveryAnswerWrite) {
    const { count } = await this.prisma.company.updateMany({
      where: { id: this.user.companyId, discoveryAnsweredAt: null },
      data: {
        discoveryChoice: choice,
        discoveryDetail: detail,
        discoveryUserId: userId,
        discoveryAnsweredAt: new Date(),
      },
    });
    return count === 1;
  }

  @BypassTenantGuard
  async existsUnscoped(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    return Boolean(company);
  }
}
