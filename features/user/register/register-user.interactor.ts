import { failConflict } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { UNLIMITED_PLAN_LIMITS, type PlanLimitsService } from "@/ee/subscription/plan-limits.service";
import type { RegisterUserCompanyRepo } from "./register-user-company.repo";
import type { RegisterUserRepo } from "./register-user.repo";
import type { Data, Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { EventService } from "@/features/event/event.service";
import type { RouteGuardService } from "@/features/auth/route-guard.service";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { WorkspaceRegistrationService } from "./workspace-registration.service";
import type { OnboardingFunnelRepo } from "@/features/onboarding-funnel/onboarding-funnel.repo";

import { z } from "zod";
import { Locale, Status } from "@/generated/prisma";

import { currentLegalDocumentVersions } from "@/constants/legal-documents";
import { env } from "@/env";

import { DomainEvent } from "@/features/event/domain-events";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { runAfterResponse } from "@/core/utils/after-response";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { zx } from "@/core/validation/validation.utils";
import { accountStateRedirect } from "@/features/auth/account-state";
import { redirectTo } from "@/core/auth/auth-outcome";
import {
  RegistrationAdAttributionSchema,
  type RegistrationAdAttribution,
} from "@/features/acquisition/ad-attribution.schema";
import { RegistrationSignupSourceSchema, type RegistrationSignupSource } from "@/features/acquisition/signup-source";
import { TEMPLATE_SLUGS, type TemplateSlug } from "@/core/templates/template-slugs";
import { memberName } from "@/core/utils/member-name";
import { startsWithTrial } from "@/features/workspace/workspace-trial-policy";
import { workspaceCreationRefusal } from "@/features/workspace/workspace-creation-limit";
import { WorkspaceNameSchema } from "@/features/workspace/workspace.schema";
import { decodeSignupCampaign } from "@/features/acquisition/signup-campaign";
import { TeamSizeSchema } from "@/features/onboarding-funnel/team-size";
import { isBusinessEmail } from "@/features/acquisition/business-email";

const RegisterUserSchema = z
  .object({
    email: z.email(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    displayLanguage: z.enum(Locale).optional(),
    avatarUrl: zx.secureUrl().or(z.literal("")).nullable(),
    agreeToTerms: z.boolean(),
    workspaceName: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      WorkspaceNameSchema.optional(),
    ),
    teamSize: TeamSizeSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (env.APP_MODE === "cloud" && data.agreeToTerms !== true) {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.termsNotAgreed },
        path: ["agreeToTerms"],
      });
    }
  });
export type RegisterUserData = Data<typeof RegisterUserSchema>;

const OutputSchema = z.object({
  redirectTo: z.enum(["/auth/pending", "/onboarding/wizard"]),
});
export type RegisterUserResult = Data<typeof OutputSchema>;

const RegistrationTargetSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("createCompany") }),
  z.object({ type: z.literal("invitation"), companyId: z.string().min(1) }),
  z.object({ type: z.literal("existingAuthUserCompanyBinding") }),
]);
export type RegistrationTarget = Data<typeof RegistrationTargetSchema>;

const RegistrationSchema = RegisterUserSchema.extend({
  sessionUserId: z.string().min(1),
  sessionEmailVerified: z.boolean(),
  adAttribution: z.array(RegistrationAdAttributionSchema),
  signupSource: RegistrationSignupSourceSchema.nullable(),
  signupTemplate: z.enum(TEMPLATE_SLUGS).nullable(),
  target: RegistrationTargetSchema,
});
type RegistrationData = Data<typeof RegistrationSchema>;

type RegistrationContext = {
  adAttribution?: RegistrationAdAttribution[];
  signupSource?: RegistrationSignupSource | null;
  signupTemplate?: TemplateSlug | null;
  target: RegistrationTarget;
};

@SystemInteractor
export class RegisterUserInteractor {
  constructor(
    private authService: AuthService,
    private repo: RegisterUserRepo,
    private eventService: EventService,
    private routeGuardService: RouteGuardService,
    private companyRepo: RegisterUserCompanyRepo,
    private registration: Pick<WorkspaceRegistrationService, "createCompanyAndUser">,
    private seats: Pick<PlanLimitsService, "admitMembers"> = UNLIMITED_PLAN_LIMITS,
    private funnel?: Pick<OnboardingFunnelRepo, "recordFunnelEventUnscoped">,
  ) {}

  async invoke(
    data: RegisterUserData,
    context: RegistrationContext,
  ): Promise<Awaited<Validated<RegisterUserResult>> | Redirect> {
    const resolution = await this.routeGuardService.resolveAccountState();
    if (!resolution.sessionUser) return redirectTo("/auth/signin");
    if (resolution.state !== "unregistered") return redirectTo(accountStateRedirect(resolution.state) ?? "/");
    if (context.target.type === "invitation" && resolution.emailVerified !== true)
      return redirectTo("/auth/verify-email");

    return this.register({
      ...data,
      email: resolution.sessionUser.email,
      sessionUserId: resolution.sessionUser.id,
      sessionEmailVerified: resolution.emailVerified === true,
      adAttribution: context.adAttribution ?? [],
      signupSource: context.signupSource ?? null,
      signupTemplate: context.signupTemplate ?? null,
      target: context.target,
    });
  }

  @Validate(RegistrationSchema)
  private async register(data: RegistrationData): Promise<Awaited<Validated<RegisterUserResult>> | Redirect> {
    const plannedCompanyId =
      data.target.type === "invitation"
        ? data.target.companyId
        : data.target.type === "existingAuthUserCompanyBinding"
          ? await this.repo.findAuthUserCompanyIdUnscoped(data.sessionUserId)
          : null;

    return runInTransaction(
      () => this.registerLocked(data, plannedCompanyId),
      plannedCompanyId ? { companyId: plannedCompanyId } : undefined,
    ).catch(unwoundFailure);
  }

  @ValidateOutput(OutputSchema)
  private async registerLocked(
    data: RegistrationData,
    plannedCompanyId: string | null | undefined,
  ): Promise<Awaited<Validated<RegisterUserResult>> | Redirect> {
    const {
      sessionUserId,
      sessionEmailVerified,
      adAttribution,
      signupSource,
      signupTemplate,
      target,
      workspaceName,
      teamSize,
      ...registrationData
    } = data;
    if (plannedCompanyId && !(await this.companyRepo.existsUnscoped(plannedCompanyId)))
      return redirectTo(target.type === "invitation" ? "/auth/error?type=invalidInviteLink" : "/onboarding");

    const authUserCompanyId = await this.repo.findAuthUserCompanyIdForUpdateUnscoped(sessionUserId);
    if (authUserCompanyId === undefined) return redirectTo("/auth/signup");
    const existingUser = await this.repo.findAnyMembershipUnscoped(registrationData.email);
    if (existingUser) {
      return redirectTo(
        existingUser.status === Status.pendingAuthorization
          ? "/auth/pending"
          : existingUser.status === Status.inactive
            ? "/auth/error?type=inactiveUser"
            : "/onboarding/wizard",
      );
    }
    if (target.type === "existingAuthUserCompanyBinding" && authUserCompanyId !== plannedCompanyId)
      return redirectTo("/onboarding");

    const companyId =
      target.type === "invitation"
        ? target.companyId
        : target.type === "existingAuthUserCompanyBinding"
          ? authUserCompanyId
          : null;
    if (!companyId && target.type !== "createCompany") return redirectTo("/onboarding");
    const creationRefused = companyId
      ? null
      : await workspaceCreationRefusal({ authUserId: sessionUserId, emailVerified: sessionEmailVerified }, this.repo);
    if (creationRefused) return creationRefused;
    if (
      companyId &&
      target.type === "existingAuthUserCompanyBinding" &&
      (await this.repo.hasLeftMembershipUnscoped(registrationData.email, companyId))
    )
      return redirectTo("/onboarding");

    const isNewCloudCompany = env.APP_MODE === "cloud" && target.type === "createCompany";
    const eligibleAdAttribution =
      env.APP_MODE === "cloud"
        ? adAttribution.filter((attribution) => attribution.expiresAt.getTime() > Date.now())
        : [];

    if (target.type === "invitation") {
      const refused = await this.seats.admitMembers(1, target.companyId);
      if (refused) return failConflict(CustomErrorCode.planMemberLimitReached, [], refused);
    }
    if (companyId && (await this.repo.hasLeftMembershipUnscoped(registrationData.email, companyId)))
      await this.authService.revokeMembershipCredentials(sessionUserId, companyId);
    const attribution =
      !companyId && isNewCloudCompany
        ? await this.repo.takeSignupAttributionUnscoped(sessionUserId)
        : { lastPage: null, campaign: null };
    const signupLastPage = attribution.lastPage;
    const signupCampaign = decodeSignupCampaign(attribution.campaign);
    const tenantUser = companyId
      ? await this.repo.registerExistingCompanyOrThrow({
          ...registrationData,
          companyId,
        })
      : await this.registration.createCompanyAndUser({
          ...registrationData,
          adAttribution: eligibleAdAttribution,
          signupSource: env.APP_MODE === "cloud" ? signupSource : null,
          workspace: {
            name: workspaceName ?? null,
            createdByAuthUserId: sessionUserId,
            trial: await startsWithTrial(sessionUserId, this.repo),
            signupTemplate: env.APP_MODE === "cloud" ? signupTemplate : null,
            signupLastPage,
            signupCampaign,
            teamSize: teamSize ?? null,
          },
        });
    if (target.type === "invitation") {
      await this.funnel?.recordFunnelEventUnscoped({
        companyId: target.companyId,
        type: "inviteAccepted",
        occurredAt: new Date(),
      });
    }

    await this.repo.bindAuthUserToCompanyOrThrowUnscoped({
      authUserId: sessionUserId,
      companyId: tenantUser.companyId,
    });
    if (isNewCloudCompany && registrationData.agreeToTerms)
      await this.repo.recordAccountLegalVersionsUnscoped(sessionUserId, currentLegalDocumentVersions());

    await runWithTenant(tenantUser, async () => {
      if (isNewCloudCompany) {
        await this.eventService.publish(DomainEvent.LEGAL_DOCUMENTS_ACCEPTED, {
          entityId: tenantUser.companyId,
          payload: {
            versions: currentLegalDocumentVersions(),
            acceptingEmail: tenantUser.email,
            acceptanceType: "initial-onboarding",
          },
        });
      }

      await this.eventService.publish(DomainEvent.USER_REGISTERED, {
        entityId: tenantUser.id,
        payload: {
          email: tenantUser.email,
          firstName: tenantUser.firstName,
          lastName: tenantUser.lastName,
          status: tenantUser.status,
          avatarUrl: tenantUser.avatarUrl,
          roleId: tenantUser.roleId,
          isNewCompany: target.type === "createCompany",
        },
      });

      runAfterResponse(() =>
        this.authService.sendNewUserNotificationEmail({
          email: tenantUser.email,
          name: memberName(tenantUser),
          signup:
            target.type === "createCompany"
              ? {
                  businessEmail: isBusinessEmail(tenantUser.email),
                  teamSize: teamSize ?? null,
                  campaign: signupCampaign,
                  template: env.APP_MODE === "cloud" ? signupTemplate : null,
                  lastPage: signupLastPage,
                }
              : undefined,
        }),
      );
    });

    return {
      ok: true as const,
      data: {
        redirectTo: tenantUser.status === Status.pendingAuthorization ? "/auth/pending" : "/onboarding/wizard",
      },
    };
  }
}
