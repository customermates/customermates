import type { PermissionService } from "@/core/base/permission.service";
import type { RecordMemberRepo } from "./record-member.repo";
import type { RepoArgs } from "@/core/utils/types";
import type { GetOnboardingWizardProgressRepo } from "@/features/onboarding-wizard/get-onboarding-wizard-progress.repo";
import type { SaveOnboardingWizardProgressRepo } from "@/features/onboarding-wizard/save-onboarding-wizard-progress.repo";
import type { CompleteOnboardingSetupStepRepo } from "@/features/onboarding-wizard/complete-onboarding-setup-step.repo";
import type { DeactivateUsersAfterSubscriptionGracePeriodRepo } from "@/ee/lifecycle/deactivate-users-after-subscription-grace-period.repo";
import type { ExpireAdAttributionRepo } from "@/ee/lifecycle/expire-ad-attribution.repo";
import type { SendLegalDocumentNoticesRepo } from "@/ee/lifecycle/send-legal-document-notices.repo";
import type { SendTrialExtensionOfferRepo } from "@/ee/lifecycle/send-trial-extension-offer.repo";
import type { SendWelcomeAndDemoRepo } from "@/ee/lifecycle/send-welcome-and-demo.repo";
import type { DeleteAccountsForPlanUserRepo } from "@/ee/messaging/connect/delete-accounts-for-plan-user.repo";
import type { WebhookUserRepo } from "@/ee/messaging/webhooks/account/webhook-user.repo";
import type { WithdrawAdAttributionRepo } from "@/features/acquisition/withdraw-ad-attribution.repo";
import type { CompleteOnboardingWizardRepo } from "@/features/onboarding-wizard/complete-onboarding-wizard.repo";
import type { FindUsersByIdsRepo } from "@/core/validation/validators/find-users-by-ids.repo";
import type { FindUserSummariesRepo } from "@/features/user/find-user-summaries.repo";
import type { GetUserByIdRepo } from "@/features/user/get/get-user-by-id.repo";
import type { GetUsersRepo } from "@/features/user/get/get-users.repo";
import type { RegisterUserRepo, SignupAttribution } from "@/features/user/register/register-user.repo";
import type { AdminUpdateUserDetailsRepo } from "@/features/user/upsert/admin-update-user-details.repo";
import type { UpdateUserDetailsRepo } from "@/features/user/upsert/update-user-details.repo";
import type { Prisma } from "@/generated/prisma";
import type { CountActiveUsersRepo } from "./count-active-users.repo";
import type { CountPendingMembersRepo } from "./count-pending-members.repo";
import type { ResolveUserOptionsRepo } from "./get/resolve-user-options.repo";
import type { FindUserRepo } from "./find-user.repo";
import type { BillingUsageRepo } from "@/features/billing-usage/billing-usage.repo";
import type { WorkspaceMembershipRepo } from "@/features/workspace/workspace-membership.repo";
import type { LeaveWorkspaceRepo } from "@/features/workspace/leave-workspace.repo";
import type { JoinWorkspaceRepo } from "@/features/workspace/join-workspace.repo";
import type { RemoveWorkspaceMemberRepo } from "@/features/workspace/remove-workspace-member.repo";
import type { FreePlanMemberRepo } from "@/ee/subscription/free-plan-member.repo";
import type { LegalDocumentVersions } from "@/constants/legal-documents";

import { Status, SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import { type MemberDto, type TenantUser } from "./user.schema";

import { type GetQueryParams } from "@/core/base/base-get.schema";
import { QueryRepository } from "@/core/base/query-repository";
import { memberListWhere, userAccessWhere } from "./user-access";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { FilterFieldKey } from "@/core/types/filter-field-key";
import { FILTER_FIELD_DEFAULT_OPERATORS } from "@/core/types/filter-field-operators";
import { DAY_MS } from "@/core/utils/date";
import { jsonObject } from "@/core/utils/json-object";
import { memberNameOrEmail } from "@/core/utils/member-name";
import { AUTOMATION_DISABLED_REASON_PLAN_PAUSED } from "@/features/automation-rules/automation-disabled-reason";
import { seatChange } from "@/features/billing-usage/billing-usage-changes";
import { withConfirmedLogin } from "@/features/user/confirmed-logins";
import { strandsLastPlatformOperator } from "@/features/user/platform-operator-logins";

const NO_PLAN_PAUSE = { pausedByPlanAt: null, planPauseNoticeSentAt: null } as const;

function recordActorSelect(companyId: string) {
  return {
    id: true,
    status: true,
    role: {
      select: {
        id: true,
        companyId: true,
        isSystemRole: true,
        permissions: {
          where: { companyId },
          select: { resource: true, action: true },
        },
      },
    },
  } as const satisfies Prisma.UserSelect;
}

export class PrismaUserRepo
  extends QueryRepository
  implements
    FindUserRepo,
    GetUsersRepo,
    FindUsersByIdsRepo,
    FindUserSummariesRepo,
    GetUserByIdRepo,
    ResolveUserOptionsRepo,
    RegisterUserRepo,
    UpdateUserDetailsRepo,
    AdminUpdateUserDetailsRepo,
    SendWelcomeAndDemoRepo,
    SendTrialExtensionOfferRepo,
    DeactivateUsersAfterSubscriptionGracePeriodRepo,
    DeleteAccountsForPlanUserRepo,
    CountActiveUsersRepo,
    CountPendingMembersRepo,
    CompleteOnboardingWizardRepo,
    GetOnboardingWizardProgressRepo,
    SaveOnboardingWizardProgressRepo,
    CompleteOnboardingSetupStepRepo,
    WebhookUserRepo,
    SendLegalDocumentNoticesRepo,
    ExpireAdAttributionRepo,
    WithdrawAdAttributionRepo,
    RecordMemberRepo,
    WorkspaceMembershipRepo,
    LeaveWorkspaceRepo,
    JoinWorkspaceRepo,
    RemoveWorkspaceMemberRepo,
    FreePlanMemberRepo
{
  constructor(
    private readonly permissions: PermissionService,
    private readonly billingUsage: BillingUsageRepo,
  ) {
    super();
  }

  async setOperatorStatusCompanyWide(
    companyId: string,
    userId: string,
    status: Status,
    agentCreditActivatedAt?: Date | null,
  ): Promise<void> {
    const before = await this.prisma.user.findFirst({
      where: { id: userId, companyId },
      select: { status: true },
    });
    await this.prisma.user.update({
      where: { id: userId, companyId },
      data: {
        status,
        ...(agentCreditActivatedAt === undefined ? {} : { agentCreditActivatedAt }),
        ...(status === Status.active ? NO_PLAN_PAUSE : {}),
      },
    });
    await this.billingUsage.recordSeats(companyId, seatChange(userId, before?.status, status));
  }

  @BypassTenantGuard
  async setPlatformOperatorUnscoped(email: string, isPlatformOperator: boolean): Promise<void> {
    await this.prisma.authUser.updateMany({
      where: { email: { in: [email], mode: "insensitive" } },
      data: { isPlatformOperator },
    });
  }

  @BypassTenantGuard
  async deleteAuthIdentitiesUnscoped(identityIds: string[]): Promise<void> {
    await this.prisma.authUser.deleteMany({
      where: { id: { in: identityIds } },
    });
  }

  @BypassTenantGuard
  async deleteUnconfirmedPasswordLoginUnscoped(email: string): Promise<void> {
    const address = email.trim().toLowerCase();
    if (await this.findAnyMembershipUnscoped(address)) return;

    await this.prisma.authUser.deleteMany({
      where: {
        email: address,
        emailVerified: false,
        authaccounts: { every: { providerId: "credential" } },
        authsessions: { none: { expiresAt: { gt: new Date() } } },
      },
    });
  }

  @BypassTenantGuard
  async detachAuthIdentitiesFromCompanyUnscoped(companyId: string): Promise<number> {
    const cleared = await this.prisma.authUser.updateMany({
      where: { companyId },
      data: { companyId: null },
    });
    return cleared.count;
  }

  @BypassTenantGuard
  async touchLastActiveUnscoped(
    member: Pick<TenantUser, "id" | "companyId" | "updatedAt">,
    staleBefore: Date,
  ): Promise<void> {
    await this.prisma.user.updateMany({
      where: {
        id: member.id,
        companyId: member.companyId,
        updatedAt: member.updatedAt,
        OR: [{ lastActiveAt: null }, { lastActiveAt: { lt: staleBefore } }],
      },
      data: { lastActiveAt: new Date(), updatedAt: member.updatedAt },
    });
  }

  @BypassTenantGuard
  async markMembershipActiveUnscoped(email: string, companyId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { email, companyId, leftAt: null },
      data: { lastActiveAt: new Date() },
    });
  }

  @BypassTenantGuard
  async withdrawPendingMembershipUnscoped(email: string, companyId: string): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: {
        email,
        companyId,
        leftAt: null,
        status: Status.pendingAuthorization,
      },
      data: { status: Status.inactive, leftAt: new Date() },
    });
    return count > 0;
  }

  @BypassTenantGuard
  async findUserByIdOrThrowUnscoped(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: this.tenantUserSelect,
    });
  }

  private get tenantUserSelect() {
    return {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      companyId: true,
      roleId: true,
      status: true,
      displayLanguage: true,
      formattingLocale: true,
      theme: true,
      avatarUrl: true,
      agreeToTerms: true,
      lastActiveAt: true,
      onboardingWizardCompletedAt: true,
      onboardingWikiStepCompletedAt: true,
      createdAt: true,
      updatedAt: true,
      company: { select: { slug: true } },
      role: {
        select: {
          id: true,
          name: true,
          description: true,
          isSystemRole: true,
          createdAt: true,
          updatedAt: true,
          permissions: {
            select: {
              id: true,
              resource: true,
              action: true,
            },
          },
        },
      },
    } as const satisfies Prisma.UserSelect;
  }

  private get userSelect() {
    return {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      roleId: true,
      status: true,
      avatarUrl: true,
      leftAt: true,
      pausedByPlanAt: true,
      createdAt: true,
      updatedAt: true,
    } as const;
  }

  getSortableFields() {
    return [
      {
        field: "name",
        resolvedFields: ["firstName", "lastName"],
        collate: true,
      },
      { field: "createdAt", resolvedFields: ["createdAt"] },
      { field: "updatedAt", resolvedFields: ["updatedAt"] },
    ];
  }

  getSearchableFields() {
    return [{ field: "firstName" }, { field: "lastName" }];
  }

  getFilterableFields() {
    return Promise.resolve([
      {
        field: FilterFieldKey.status,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.status],
      },
      {
        field: FilterFieldKey.updatedAt,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.updatedAt],
      },
      {
        field: FilterFieldKey.createdAt,
        operators: FILTER_FIELD_DEFAULT_OPERATORS[FilterFieldKey.createdAt],
      },
    ]);
  }

  async getItems(params: GetQueryParams) {
    return this.list({
      model: "user",
      baseWhere: memberListWhere(this.permissions),
      select: this.userSelect,
      params,
      map: (user: Prisma.UserGetPayload<{ select: PrismaUserRepo["userSelect"] }>) => user,
    });
  }

  async getCount(params: GetQueryParams) {
    const { where } = await this.buildQueryArgs(params, memberListWhere(this.permissions));

    return await this.prisma.user.count({ where });
  }

  async findIds(ids: Set<string>) {
    if (ids.size === 0) return new Set<string>();

    const users = await this.prisma.user.findMany({
      where: {
        ...userAccessWhere(this.permissions),
        AND: [{ id: { in: Array.from(ids) } }],
      },
      select: { id: true },
    });

    return new Set(users.map((user) => user.id));
  }

  resolveUserOptions(ids: string[]) {
    return this.prisma.user.findMany({
      where: {
        ...userAccessWhere(this.permissions),
        AND: [{ id: { in: ids } }],
      },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
      take: 100,
    });
  }

  async getUserById(id: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        ...userAccessWhere(this.permissions),
        AND: [{ id }],
      },
      select: this.userSelect,
    });

    return user satisfies MemberDto | null;
  }

  @Transaction
  async updateDetailsOrThrow(args: RepoArgs<UpdateUserDetailsRepo, "updateDetailsOrThrow">) {
    const { id: userId, companyId } = this.user;

    await this.prisma.user.updateMany({
      data: {
        firstName: args.firstName,
        lastName: args.lastName,
        avatarUrl: args.avatarUrl,
        theme: args.theme,
        displayLanguage: args.displayLanguage,
        formattingLocale: args.formattingLocale,
      },
      where: { id: userId, companyId },
    });
    await this.billingUsage.recordSeats(companyId, []);

    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId, companyId },
      select: {
        firstName: true,
        lastName: true,
        avatarUrl: true,
        theme: true,
        displayLanguage: true,
        formattingLocale: true,
      },
    });
  }

  @BypassTenantGuard
  async applyPersonalProfileToOtherMembershipsUnscoped(
    args: RepoArgs<UpdateUserDetailsRepo, "applyPersonalProfileToOtherMembershipsUnscoped">,
  ) {
    const memberships = await this.prisma.user.findMany({
      where: { email: args.email, id: { not: args.exceptUserId }, leftAt: null },
      select: { id: true, companyId: true, firstName: true, lastName: true },
    });
    if (memberships.length === 0) return [];

    await this.prisma.user.updateMany({
      where: {
        id: { in: memberships.map((membership) => membership.id) },
        email: args.email,
      },
      data: args.profile,
    });

    return memberships;
  }

  @Transaction
  async markOnboardingWizardCompleted(args: RepoArgs<CompleteOnboardingWizardRepo, "markOnboardingWizardCompleted">) {
    const { companyId } = this.user;

    await this.prisma.user.updateMany({
      data: { onboardingWizardCompletedAt: new Date() },
      where: { id: args.userId, companyId },
    });
  }

  async findOnboardingWizardProgressOrThrow() {
    const { id, companyId } = this.user;
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id, companyId },
      select: { onboardingWizardProgress: true },
    });
    return user.onboardingWizardProgress;
  }

  async saveOnboardingWizardProgress(
    progress: RepoArgs<SaveOnboardingWizardProgressRepo, "saveOnboardingWizardProgress">,
  ) {
    const { id, companyId } = this.user;
    const result = await this.prisma.user.updateMany({
      where: {
        id,
        companyId,
        status: Status.active,
        onboardingWizardCompletedAt: null,
      },
      data: { onboardingWizardProgress: progress },
    });
    return result.count === 1;
  }

  async markOnboardingSetupStepCompleted(
    args: RepoArgs<CompleteOnboardingSetupStepRepo, "markOnboardingSetupStepCompleted">,
  ) {
    const { companyId } = this.user;
    await this.prisma.user.updateMany({
      data: { onboardingWikiStepCompletedAt: new Date() },
      where: {
        id: args.userId,
        companyId,
        onboardingWikiStepCompletedAt: null,
      },
    });
  }

  async reopenOnboardingSetupStep(args: RepoArgs<CompleteOnboardingSetupStepRepo, "reopenOnboardingSetupStep">) {
    const { companyId } = this.user;
    await this.prisma.user.updateMany({
      data: { onboardingWikiStepCompletedAt: null },
      where: { id: args.userId, companyId },
    });
  }

  @Transaction
  async adminUpdateDetailsOrThrow(args: RepoArgs<AdminUpdateUserDetailsRepo, "adminUpdateDetailsOrThrow">) {
    const { companyId } = this.user;
    const before = await this.prisma.user.findFirst({
      where: { id: args.userId, companyId },
      select: { status: true },
    });

    await this.prisma.user.update({
      data: {
        firstName: args.firstName,
        lastName: args.lastName,
        status: args.status,
        avatarUrl: args.avatarUrl,
        roleId: args.roleId,
        ...(args.status === Status.active ? NO_PLAN_PAUSE : {}),
      },
      where: { id: args.userId, companyId },
    });
    await this.billingUsage.recordSeats(companyId, seatChange(args.userId, before?.status, args.status));
  }

  async createCompanyOwnerOrThrow(args: RepoArgs<RegisterUserRepo, "createCompanyOwnerOrThrow">) {
    const user = await this.prisma.user.create({
      data: {
        agreeToTerms: args.agreeToTerms,
        firstName: args.firstName,
        lastName: args.lastName,
        email: args.email,
        avatarUrl: args.avatarUrl,
        displayLanguage: args.displayLanguage,
        status: Status.active,
        companyId: args.companyId,
        roleId: args.roleId,
        lastActiveAt: new Date(),
        agentCreditActivatedAt: new Date(),
        ...args.preferences,
      },
    });
    await this.billingUsage.recordSeats(args.companyId, [user.id]);

    for (const attribution of args.adAttribution ?? []) {
      await this.prisma.adAttribution.create({
        data: {
          companyId: args.companyId,
          userId: user.id,
          provider: attribution.provider,
          identifierKind: attribution.identifierKind,
          identifierValue: attribution.identifierValue,
          clickedAt: attribution.clickedAt,
          capturedAt: attribution.capturedAt,
          consentedAt: attribution.consentedAt,
          consentNoticeVersion: attribution.consentNoticeVersion,
          expiresAt: attribution.expiresAt,
        },
      });
    }

    const tenantUser = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: this.tenantUserSelect,
    });

    return { user: tenantUser, createdAt: user.createdAt };
  }

  async clearAdAttributionForUser(args: { userId: string }) {
    const result = await this.prisma.adAttribution.deleteMany({
      where: { userId: args.userId, companyId: this.companyId },
    });
    return result.count > 0;
  }

  @BypassTenantGuard
  async expireAdAttributionUnscoped(now: Date) {
    const result = await this.prisma.adAttribution.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return result.count;
  }

  @Transaction
  async registerExistingCompanyOrThrow(args: RepoArgs<RegisterUserRepo, "registerExistingCompanyOrThrow">) {
    const existing = await this.prisma.user.findFirst({
      where: { email: args.email, companyId: args.companyId },
      select: { id: true, leftAt: true },
    });
    if (existing && !existing.leftAt) throw new Error("User already exists.");

    const profile = {
      agreeToTerms: args.agreeToTerms,
      firstName: args.firstName,
      lastName: args.lastName,
      avatarUrl: args.avatarUrl,
      displayLanguage: args.displayLanguage,
      status: Status.pendingAuthorization,
      onboardingWizardCompletedAt: new Date(),
    };
    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id, companyId: args.companyId },
          data: {
            ...profile,
            leftAt: null,
            roleId: null,
            agentCreditActivatedAt: null,
            pausedByPlanAt: null,
            planPauseNoticeSentAt: null,
          },
        })
      : await this.prisma.user.create({
          data: { ...profile, email: args.email, companyId: args.companyId },
        });

    const tenantUser = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: this.tenantUserSelect,
    });

    return tenantUser;
  }

  async strandsLastPlatformOperatorCompanyWide(userId: string) {
    return this.strandsLastPlatformOperatorUnscoped({ id: userId, companyId: this.user.companyId });
  }

  @BypassTenantGuard
  async strandsLastPlatformOperatorUnscoped(ending: { id: string; companyId: string }) {
    return strandsLastPlatformOperator(this.prisma, ending);
  }

  async findUserSummaries(userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { companyId: this.user.companyId, id: { in: ids } },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true },
    });
    return new Map(users.map((user) => [user.id, user]));
  }

  async findMemberCompanyWide(reference: { id: string } | { email: string }) {
    return this.prisma.user.findFirst({
      where: { ...reference, companyId: this.user.companyId },
      select: { ...this.tenantUserSelect, leftAt: true },
    });
  }

  @BypassTenantGuard
  async findMembershipUnscoped(email: string, companyId: string) {
    return this.prisma.user.findFirst({
      where: { email, companyId, leftAt: null },
      select: this.tenantUserSelect,
    });
  }

  @BypassTenantGuard
  async findMembershipBySlugUnscoped(email: string, slug: string) {
    return this.prisma.user.findFirst({
      where: { email, leftAt: null, company: { slug } },
      select: this.tenantUserSelect,
    });
  }

  @BypassTenantGuard
  async findAnyMembershipUnscoped(email: string) {
    return this.prisma.user.findFirst({
      where: { email, leftAt: null },
      orderBy: [{ lastActiveAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
      select: this.tenantUserSelect,
    });
  }

  @BypassTenantGuard
  async listMembershipsUnscoped(email: string) {
    return this.prisma.user.findMany({
      where: { email, leftAt: null },
      orderBy: [{ lastActiveAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
      select: { companyId: true, status: true },
    });
  }

  @BypassTenantGuard
  async listWorkspaceMembershipsUnscoped(email: string) {
    const memberships = await this.prisma.user.findMany({
      where: { email, leftAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        companyId: true,
        status: true,
        pausedByPlanAt: true,
        createdAt: true,
        role: { select: { name: true, isSystemRole: true } },
        company: {
          select: {
            name: true,
            slug: true,
            createdAt: true,
            brand: { select: { logoKey: true } },
            subscription: {
              select: { status: true, plan: true, trialEndDate: true },
            },
            users: {
              where: { status: Status.active, leftAt: null, role: { isSystemRole: true } },
              select: { id: true },
              take: 1,
            },
            _count: { select: { users: { where: { status: Status.active } } } },
          },
        },
      },
    });

    return memberships.map(({ company: { users: activeAdmins, ...company }, ...membership }) => ({
      ...membership,
      company: { ...company, hasActiveAdmin: activeAdmins.length > 0 },
    }));
  }

  @BypassTenantGuard
  async hasLeftMembershipUnscoped(email: string, companyId: string) {
    const count = await this.prisma.user.count({
      where: { email, companyId, leftAt: { not: null } },
    });
    return count > 0;
  }

  @BypassTenantGuard
  async hasCreatedWorkspaceUnscoped(authUserId: string) {
    return (await this.countCreatedWorkspacesUnscoped(authUserId)) > 0;
  }

  @BypassTenantGuard
  async hasConsumedTrialUnscoped(authUserId: string) {
    const login = await this.prisma.authUser.findUnique({
      where: { id: authUserId },
      select: { trialConsumedAt: true },
    });
    return Boolean(login?.trialConsumedAt);
  }

  @BypassTenantGuard
  async listCompanyMembersUnscoped(companyId: string) {
    return this.prisma.user.findMany({ where: { companyId }, select: { id: true, email: true } });
  }

  @BypassTenantGuard
  async listActiveAdminIdsUnscoped(companyId: string) {
    const admins = await this.prisma.user.findMany({
      where: { companyId, leftAt: null, status: Status.active, role: { isSystemRole: true } },
      select: { id: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return admins.map((admin) => admin.id);
  }

  @BypassTenantGuard
  async markTrialConsumedUnscoped(authUserId: string) {
    await this.prisma.authUser.updateMany({
      where: { id: authUserId, trialConsumedAt: null },
      data: { trialConsumedAt: new Date() },
    });
  }

  @BypassTenantGuard
  async recordSignupAttributionUnscoped(authUserId: string, attribution: Partial<SignupAttribution>) {
    const { lastPage, campaign } = attribution;
    if (lastPage) {
      await this.prisma.authUser.updateMany({
        where: { id: authUserId, companyId: null, signupLastPage: null },
        data: { signupLastPage: lastPage },
      });
    }
    if (campaign) {
      await this.prisma.authUser.updateMany({
        where: { id: authUserId, companyId: null, signupCampaign: null },
        data: { signupCampaign: campaign },
      });
    }
  }

  @BypassTenantGuard
  async takeSignupAttributionUnscoped(authUserId: string): Promise<SignupAttribution> {
    const authUser = await this.prisma.authUser.findUnique({
      where: { id: authUserId },
      select: { signupLastPage: true, signupCampaign: true },
    });
    const taken = { lastPage: authUser?.signupLastPage ?? null, campaign: authUser?.signupCampaign ?? null };
    if (taken.lastPage || taken.campaign) {
      await this.prisma.authUser.updateMany({
        where: { id: authUserId },
        data: { signupLastPage: null, signupCampaign: null },
      });
    }
    return taken;
  }

  @BypassTenantGuard
  async countCreatedWorkspacesUnscoped(authUserId: string) {
    const created = await this.prisma.company.count({
      where: { createdByAuthUserId: authUserId },
    });
    const login = await this.prisma.authUser.findUnique({
      where: { id: authUserId },
      select: { email: true },
    });
    if (!login) return created;

    const unattributed = await this.prisma.company.findMany({
      where: {
        createdByAuthUserId: null,
        users: { some: { email: login.email, role: { isSystemRole: true } } },
      },
      select: {
        users: {
          where: { role: { isSystemRole: true } },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { email: true },
        },
      },
    });
    return created + unattributed.filter((company) => company.users[0]?.email === login.email).length;
  }

  @BypassTenantGuard
  async countWorkspacesCreatedSinceUnscoped(authUserId: string, since: Date) {
    return this.prisma.company.count({ where: { createdByAuthUserId: authUserId, createdAt: { gte: since } } });
  }

  @BypassTenantGuard
  async findAccountLegalVersionsUnscoped(authUserId: string): Promise<Partial<LegalDocumentVersions> | null> {
    const login = await this.prisma.authUser.findUnique({ where: { id: authUserId }, select: { legalVersions: true } });
    return jsonObject(login?.legalVersions) as Partial<LegalDocumentVersions> | null;
  }

  @BypassTenantGuard
  async recordAccountLegalVersionsUnscoped(authUserId: string, versions: LegalDocumentVersions) {
    await this.prisma.authUser.update({ where: { id: authUserId }, data: { legalVersions: versions } });
  }

  @BypassTenantGuard
  async findMembershipProfileUnscoped(email: string) {
    return this.prisma.user.findFirst({
      where: { email },
      orderBy: [{ leftAt: { sort: "desc", nulls: "first" } }, { lastActiveAt: { sort: "desc", nulls: "last" } }],
      select: {
        firstName: true,
        lastName: true,
        avatarUrl: true,
        displayLanguage: true,
        formattingLocale: true,
        theme: true,
      },
    });
  }

  async leaveCompanyWide(userId: string): Promise<boolean> {
    const { companyId } = this.user;
    const before = await this.prisma.user.findFirst({
      where: { id: userId, companyId, leftAt: null },
      select: { status: true },
    });
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, companyId, leftAt: null },
      data: {
        status: Status.inactive,
        leftAt: new Date(),
        agentCreditActivatedAt: null,
        pausedByPlanAt: null,
        planPauseNoticeSentAt: null,
      },
    });
    if (count > 0) await this.billingUsage.recordSeats(companyId, seatChange(userId, before?.status, Status.inactive));
    return count > 0;
  }

  @BypassTenantGuard
  async setLastUsedCompanyUnscoped(authUserId: string, companyId: string | null) {
    await this.prisma.authUser.update({
      where: { id: authUserId },
      data: { companyId },
    });
  }

  @BypassTenantGuard
  async findLoginIdUnscoped(email: string) {
    const authUser = await this.prisma.authUser.findUnique({
      where: { email },
      select: { id: true },
    });
    return authUser?.id ?? null;
  }

  @BypassTenantGuard
  async findAuthUserCompanyIdUnscoped(userId: string) {
    const authUser = await this.prisma.authUser.findUnique({
      where: { id: userId },
      select: { companyId: true },
    });
    return authUser?.companyId;
  }

  @BypassTenantGuard
  async findAuthUserCompanyIdForUpdateUnscoped(userId: string) {
    const [authUser] = await this.prisma.$queryRaw<Array<{ companyId: string | null }>>`
      SELECT "companyId"
      FROM "AuthUser"
      WHERE id = ${userId}
      FOR UPDATE
    `;
    return authUser?.companyId;
  }

  @BypassTenantGuard
  async findCompanyAdminsUnscoped(companyId: string) {
    return this.prisma.user.findMany({
      where: {
        companyId,
        status: { not: Status.inactive },
        role: { isSystemRole: true },
      },
      select: { id: true, email: true, firstName: true, displayLanguage: true },
    });
  }

  @BypassTenantGuard
  async findActiveLegalNoticeRecipientsUnscoped() {
    const users = await this.prisma.user.findMany({
      where: { status: Status.active },
      select: {
        id: true,
        companyId: true,
        createdAt: true,
        email: true,
        firstName: true,
        displayLanguage: true,
        formattingLocale: true,
        role: { select: { isSystemRole: true } },
        company: { select: { name: true } },
      },
    });

    return users.map((user) => ({
      id: user.id,
      companyId: user.companyId,
      companyName: user.company.name,
      createdAt: user.createdAt,
      email: user.email,
      firstName: user.firstName,
      displayLanguage: user.displayLanguage,
      formattingLocale: user.formattingLocale,
      isSystemAdministrator: user.role?.isSystemRole === true,
    }));
  }

  async countActiveUsers() {
    return await this.prisma.user.count({
      where: { companyId: this.companyId, status: Status.active },
    });
  }

  async countPendingMembers() {
    return await this.prisma.user.count({
      where: { ...memberListWhere(this.permissions), companyId: this.companyId, status: Status.pendingAuthorization },
    });
  }

  async findProspectUsers(scope?: { userId: string }) {
    const now = Date.now();
    const from = new Date(now - DAY_MS);
    const to = new Date(now);

    const users = await this.prisma.user.findMany({
      where: {
        id: scope?.userId,
        status: Status.active,
        leftAt: null,
        OR: [{ createdAt: { gt: from, lte: to } }, { welcomeEmailSentAt: null }],
        company: {
          subscription: {
            status: SubscriptionStatus.trial,
            OR: [{ trialEndDate: null }, { trialEndDate: { gt: new Date(now) } }],
          },
        },
      },
      include: { company: { select: { slug: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    return await withConfirmedLogin(this.prisma, users);
  }

  async findUsersWithTrialEndedLast24Hours() {
    const now = Date.now();
    const from = new Date(now - DAY_MS);
    const to = new Date(now);

    return await this.findUsersWithTrialEndDateBetween(from, to);
  }

  async findUsersPastSubscriptionGracePeriod() {
    const before = new Date(Date.now() - 3 * DAY_MS);

    return await this.prisma.user.findMany({
      where: {
        status: { not: Status.inactive },
        company: {
          subscription: {
            status: {
              in: [SubscriptionStatus.unPaid, SubscriptionStatus.expired],
            },
            updatedAt: { lte: before },
            AND: [
              {
                NOT: {
                  status: SubscriptionStatus.expired,
                  plan: { not: SubscriptionPlan.enterprise },
                  lemonSqueezyId: null,
                  trialEndDate: null,
                  currentPeriodEnd: null,
                },
              },
              {
                NOT: {
                  status: SubscriptionStatus.expired,
                  plan: { not: SubscriptionPlan.enterprise },
                  trialEndDate: { not: null },
                },
              },
            ],
          },
        },
      },
      include: { company: { select: { name: true } } },
    });
  }

  private async findUsersWithTrialEndDateBetween(from: Date, to: Date) {
    return await this.prisma.user.findMany({
      where: {
        status: { not: Status.inactive },
        company: {
          subscription: {
            status: SubscriptionStatus.trial,
            trialEndDate: { gt: from, lte: to },
          },
        },
      },
      include: { company: { select: { name: true } } },
    });
  }

  @BypassTenantGuard
  claimWelcomeEmailForLoginUnscoped(args: { email: string; userIds: string[]; sentAt: Date }) {
    const { email, userIds, sentAt } = args;
    const lock = `customermates:welcome-email:${email.toLowerCase()}`;

    return runInTransaction(
      async () => {
        await this.prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
        const welcomed = await this.prisma.user.count({
          where: { email: { in: [email], mode: "insensitive" }, welcomeEmailSentAt: { not: null } },
        });
        const claimed = await this.prisma.user.updateMany({
          where: { id: { in: userIds }, welcomeEmailSentAt: null },
          data: { welcomeEmailSentAt: sentAt },
        });

        return welcomed === 0 && claimed.count > 0;
      },
      { lockCompany: false },
    );
  }

  @BypassTenantGuard
  async releaseWelcomeEmailClaimForLoginUnscoped(email: string) {
    await this.prisma.user.updateMany({
      where: { email: { in: [email], mode: "insensitive" } },
      data: { welcomeEmailSentAt: null },
    });
  }

  async claimTrialExpiredOfferSent(args: { userId: string; sentAt: Date }) {
    const { userId, sentAt } = args;
    const result = await this.prisma.user.updateMany({
      where: { id: userId, trialExpiredOfferSentAt: null },
      data: { trialExpiredOfferSentAt: sentAt },
    });

    return result.count > 0;
  }

  @BypassTenantGuard
  async releaseTrialExpiredOfferClaimUnscoped(args: { userId: string; sentAt: Date }) {
    await this.prisma.user.updateMany({
      where: { id: args.userId, trialExpiredOfferSentAt: args.sentAt },
      data: { trialExpiredOfferSentAt: null },
    });
  }

  @Transaction
  async markAgentCreditActivatedOrThrow(userId: string) {
    const { companyId } = this.user;

    await this.prisma.user.update({
      where: { id: userId, companyId },
      data: { agentCreditActivatedAt: new Date() },
    });
  }

  @Transaction
  async clearAgentCreditActivatedOrThrow(userId: string) {
    const { companyId } = this.user;

    await this.prisma.user.update({
      where: { id: userId, companyId },
      data: { agentCreditActivatedAt: null },
    });
  }

  async deactivateUserOrThrow(userId: string) {
    const { companyId } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { companyId: true },
    });

    await this.withCompanyTransaction(companyId, async () => {
      const before = await this.prisma.user.findFirst({
        where: { id: userId, companyId },
        select: { status: true },
      });
      await this.prisma.user.update({
        where: { id: userId, companyId },
        data: { status: Status.inactive, agentCreditActivatedAt: null },
      });
      await this.billingUsage.recordSeats(companyId, seatChange(userId, before?.status, Status.inactive));
    });
  }

  @BypassTenantGuard
  async bindAuthUserToCompanyOrThrowUnscoped(args: { authUserId: string; companyId: string }) {
    await this.prisma.authUser.update({
      where: { id: args.authUserId },
      data: { companyId: args.companyId },
    });
  }

  @BypassTenantGuard
  async findAuthUserAccountStateUnscoped(userId: string) {
    const authUser = await this.prisma.authUser.findUnique({
      where: { id: userId },
      select: { companyId: true, emailVerified: true },
    });
    return authUser ?? undefined;
  }

  async getCurrentRecordActorCompanyWide() {
    return this.prisma.user.findFirst({
      where: { companyId: this.companyId, id: this.user.id },
      select: recordActorSelect(this.companyId),
    });
  }

  @BypassTenantGuard
  async findRecordActorUnscoped(companyId: string, userId: string) {
    return this.prisma.user.findFirst({
      where: {
        companyId,
        id: userId,
        status: Status.active,
        role: { companyId },
      },
      select: recordActorSelect(companyId),
    });
  }

  async getRecordMemberCompanyWide(userId: string) {
    return this.prisma.user.findFirst({
      where: { companyId: this.companyId, id: userId },
      select: { id: true, email: true, status: true },
    });
  }

  async findRecordAssigneesCompanyWide(ids: string[]) {
    const users = await this.prisma.user.findMany({
      where: {
        companyId: this.companyId,
        id: { in: ids },
        status: Status.active,
      },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  async getRecordMembersCompanyWide(companyId: string, userIds: string[]) {
    return this.prisma.user.findMany({
      where: { companyId, id: { in: [...new Set(userIds)] } },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true },
    });
  }

  @BypassTenantGuard
  async findWorkspacesOverFreePlanUnscoped(now: Date, maxMembers: number, maxActiveRules: number): Promise<string[]> {
    const free = await this.prisma.subscription.findMany({
      where: {
        plan: { not: SubscriptionPlan.enterprise },
        trialEndDate: { not: null },
        OR: [{ status: SubscriptionStatus.expired }, { status: SubscriptionStatus.trial, trialEndDate: { lt: now } }],
      },
      select: { companyId: true },
    });
    const companyIds = free.map((row) => row.companyId);
    if (companyIds.length === 0) return [];
    const [crowded, dormant, pending, invites, routines, rules] = await Promise.all([
      this.prisma.user.groupBy({
        by: ["companyId"],
        where: { companyId: { in: companyIds }, status: Status.active, leftAt: null },
        _count: { _all: true },
      }),
      this.prisma.user.findMany({
        where: { companyId: { in: companyIds }, status: Status.inactive, leftAt: null },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.user.findMany({
        where: { companyId: { in: companyIds }, status: Status.pendingAuthorization, leftAt: null },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.inviteToken.findMany({
        where: { companyId: { in: companyIds } },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.routine.findMany({
        where: { companyId: { in: companyIds }, enabled: true, deletedAt: null },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.automationRule.groupBy({
        by: ["companyId"],
        where: { companyId: { in: companyIds }, enabled: true },
        _count: { _all: true },
      }),
    ]);
    const staffed = new Set(crowded.map((group) => group.companyId));
    return [
      ...new Set([
        ...crowded.filter((group) => group._count._all > maxMembers).map((group) => group.companyId),
        ...dormant.filter((row) => !staffed.has(row.companyId)).map((row) => row.companyId),
        ...pending.map((row) => row.companyId),
        ...invites.map((row) => row.companyId),
        ...routines.map((row) => row.companyId),
        ...rules.filter((group) => group._count._all > maxActiveRules).map((group) => group.companyId),
      ]),
    ];
  }

  @BypassTenantGuard
  async findWorkspacesWithPlanPausesUnscoped(now: Date): Promise<string[]> {
    const [members, routines, rules] = await Promise.all([
      this.prisma.user.findMany({
        where: { pausedByPlanAt: { not: null } },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.routine.findMany({
        where: { pausedByPlanAt: { not: null } },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
      this.prisma.automationRule.findMany({
        where: { enabled: false, disabledReason: AUTOMATION_DISABLED_REASON_PLAN_PAUSED },
        select: { companyId: true },
        distinct: ["companyId"],
      }),
    ]);
    const companyIds = [...new Set([...members, ...routines, ...rules].map((row) => row.companyId))];
    if (companyIds.length === 0) return [];
    const usable = await this.prisma.subscription.findMany({
      where: {
        companyId: { in: companyIds },
        OR: [
          { status: SubscriptionStatus.active },
          { status: SubscriptionStatus.trial, OR: [{ trialEndDate: null }, { trialEndDate: { gte: now } }] },
        ],
      },
      select: { companyId: true },
    });
    return usable.map((row) => row.companyId);
  }

  @BypassTenantGuard
  async findPlanSubscriptionUnscoped(companyId: string) {
    return this.prisma.subscription.findUnique({
      where: { companyId },
      select: { status: true, plan: true, trialEndDate: true, currentPeriodEnd: true },
    });
  }

  @BypassTenantGuard
  async findOwnerEmailsUnscoped(companyId: string): Promise<string[]> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { createdByAuthUserId: true, subscription: { select: { checkoutEmail: true } } },
    });
    if (!company) return [];
    const creator = company.createdByAuthUserId
      ? await this.prisma.authUser.findUnique({ where: { id: company.createdByAuthUserId }, select: { email: true } })
      : null;
    return [creator?.email, company.subscription?.checkoutEmail].filter((email): email is string => Boolean(email));
  }

  @BypassTenantGuard
  async listMembersUnscoped(companyId: string) {
    const members = await this.prisma.user.findMany({
      where: { companyId, leftAt: null },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        createdAt: true,
        pausedByPlanAt: true,
        role: { select: { isSystemRole: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return members.map(({ role, ...member }) => ({ ...member, isAdmin: role?.isSystemRole === true }));
  }

  @BypassTenantGuard
  async pauseMembersForPlanUnscoped(args: { companyId: string; userIds: string[]; now: Date; noticeSent: boolean }) {
    if (args.userIds.length === 0) return 0;
    return this.withCompanyTransaction(args.companyId, async () => {
      const { count } = await this.prisma.user.updateMany({
        where: { companyId: args.companyId, id: { in: args.userIds }, leftAt: null, status: Status.active },
        data: {
          status: Status.inactive,
          agentCreditActivatedAt: null,
          pausedByPlanAt: args.now,
          planPauseNoticeSentAt: args.noticeSent ? args.now : null,
        },
      });
      await this.billingUsage.recordSeats(args.companyId, args.userIds);
      return count;
    });
  }

  @BypassTenantGuard
  async resumeMembersForPlanUnscoped(args: { companyId: string; userIds?: string[] }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const where = {
        companyId: args.companyId,
        leftAt: null,
        status: Status.inactive,
        pausedByPlanAt: { not: null },
        ...(args.userIds ? { id: { in: args.userIds } } : {}),
      };
      const resumed = await this.prisma.user.findMany({ where, select: { id: true } });
      if (resumed.length === 0) return 0;
      const now = new Date();
      await this.prisma.user.updateMany({
        where: { ...where, id: { in: resumed.map((user) => user.id) } },
        data: {
          status: Status.active,
          pausedByPlanAt: null,
          planPauseNoticeSentAt: null,
          agentCreditActivatedAt: now,
        },
      });
      await this.billingUsage.recordSeats(
        args.companyId,
        resumed.map((user) => user.id),
      );
      return resumed.length;
    });
  }

  @BypassTenantGuard
  async reviveMemberForPlanUnscoped(args: { companyId: string; userId: string }) {
    return this.withCompanyTransaction(args.companyId, async () => {
      const { count } = await this.prisma.user.updateMany({
        where: { companyId: args.companyId, id: args.userId, leftAt: null, status: Status.inactive },
        data: { status: Status.active, pausedByPlanAt: null, planPauseNoticeSentAt: null },
      });
      if (count > 0) await this.billingUsage.recordSeats(args.companyId, [args.userId]);
      return count;
    });
  }

  @BypassTenantGuard
  async endPendingJoinRequestsUnscoped(companyId: string, now: Date) {
    const { count } = await this.prisma.user.updateMany({
      where: { companyId, leftAt: null, status: Status.pendingAuthorization },
      data: { status: Status.inactive, leftAt: now },
    });
    return count;
  }

  @BypassTenantGuard
  async findPauseNoticeRecipientsUnscoped(limit: number, companyIds?: string[]) {
    const users = await this.prisma.user.findMany({
      where: {
        pausedByPlanAt: { not: null },
        planPauseNoticeSentAt: null,
        leftAt: null,
        status: Status.inactive,
        ...(companyIds ? { companyId: { in: companyIds } } : {}),
      },
      select: {
        id: true,
        companyId: true,
        email: true,
        firstName: true,
        displayLanguage: true,
        company: { select: { name: true } },
      },
      orderBy: { pausedByPlanAt: "asc" },
      take: limit,
    });
    return users.map(({ company, ...user }) => ({ ...user, workspaceName: company.name }));
  }

  @BypassTenantGuard
  async claimPauseNoticeUnscoped(userId: string, now: Date): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, pausedByPlanAt: { not: null }, planPauseNoticeSentAt: null },
      data: { planPauseNoticeSentAt: now },
    });
    return count === 1;
  }

  @BypassTenantGuard
  async releasePauseNoticeUnscoped(userId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, pausedByPlanAt: { not: null } },
      data: { planPauseNoticeSentAt: null },
    });
  }

  @BypassTenantGuard
  async findMemberPauseUnscoped(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { companyId: true, pausedByPlanAt: true } });
  }

  @BypassTenantGuard
  async countPlanPausedMembersUnscoped(companyId: string): Promise<number> {
    return this.prisma.user.count({ where: { companyId, leftAt: null, pausedByPlanAt: { not: null } } });
  }

  @BypassTenantGuard
  async countActiveMembersUnscoped(companyId: string): Promise<number> {
    return this.prisma.user.count({ where: { companyId, status: Status.active, leftAt: null } });
  }

  @BypassTenantGuard
  async findActiveKeeperNameUnscoped(companyId: string): Promise<string | null> {
    const find = (admin: boolean) =>
      this.prisma.user.findFirst({
        where: { companyId, leftAt: null, status: Status.active, ...(admin ? { role: { isSystemRole: true } } : {}) },
        select: { firstName: true, lastName: true, email: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
    const keeper = (await find(true)) ?? (await find(false));
    if (!keeper) return null;
    return memberNameOrEmail(keeper);
  }
}
