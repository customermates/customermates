import { z } from "zod";

import { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import { ONBOARDING_STEPS } from "./first-steps";
import { NOT_ACTIVE_REASONS } from "./workspace-activation";
import { OperatorReadReasonSchema } from "./operator.schema";
import { PLAN_IDS } from "@/core/commercial/plan-catalog";
import { SignupCampaignSchema } from "@/features/acquisition/signup-campaign";
import { TeamSizeSchema } from "@/features/onboarding-funnel/team-size";

export const BILLING_USAGE_MONTH_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;

export const BillingUsageMonthSchema = z.string().regex(BILLING_USAGE_MONTH_PATTERN);

export const GetOperatorBillingUsageSchema = z
  .object({
    month: BillingUsageMonthSchema,
    companyId: z.uuid().optional(),
    reason: OperatorReadReasonSchema,
  })
  .strict();
export type GetOperatorBillingUsageData = z.infer<typeof GetOperatorBillingUsageSchema>;

const BillingUsageCoverageDtoSchema = z.object({
  complete: z.boolean(),
  recordedFrom: z.date().nullable(),
  inexactTimes: z.boolean(),
});
export type BillingUsageCoverageDto = z.infer<typeof BillingUsageCoverageDtoSchema>;

export const BillingUsageSeatDtoSchema = z.object({
  userId: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  roleName: z.string().nullable(),
  addedAt: z.date(),
  addedAtExact: z.boolean(),
  deactivatedAt: z.date().nullable(),
  deactivatedAtExact: z.boolean(),
});
export type BillingUsageSeatDto = z.infer<typeof BillingUsageSeatDtoSchema>;

export const BillingUsageChannelDtoSchema = z.object({
  accountId: z.string(),
  provider: z.string().nullable(),
  identifier: z.string().nullable(),
  connectedAt: z.date(),
  connectedAtExact: z.boolean(),
  disconnectedAt: z.date().nullable(),
  disconnectedAtExact: z.boolean(),
});
export type BillingUsageChannelDto = z.infer<typeof BillingUsageChannelDtoSchema>;

export const BILLING_SOURCES = ["lemonSqueezy", "manual"] as const;

export const WorkspaceSubscriptionDtoSchema = z.object({
  plan: z.enum(SubscriptionPlan),
  status: z.enum(SubscriptionStatus),
  billing: z.enum(BILLING_SOURCES),
  quantity: z.number().int().nullable(),
  trialEndDate: z.date().nullable(),
  currentPeriodEnd: z.date().nullable(),
  enterpriseAgentCreditsPerUser: z.number().int().nullable(),
  trialEnded: z.boolean(),
  effectivePlan: z.enum(PLAN_IDS),
});
export type WorkspaceSubscriptionDto = z.infer<typeof WorkspaceSubscriptionDtoSchema>;

export const WorkspaceAcquisitionDtoSchema = z.object({
  signupTemplate: z.string().nullable(),
  lastPageBeforeSignup: z.string().nullable(),
  campaign: SignupCampaignSchema.nullable(),
  teamSize: TeamSizeSchema.nullable(),
  businessEmail: z.boolean().nullable(),
  company: z.boolean().nullable(),
  discovery: z
    .object({ choice: z.string().nullable(), detail: z.string().nullable(), answeredAt: z.date() })
    .nullable(),
  consentedSource: z
    .object({
      job: z.string().nullable(),
      landingPath: z.string(),
      referrerHost: z.string().nullable(),
      utmSource: z.string().nullable(),
      utmMedium: z.string().nullable(),
      utmCampaign: z.string().nullable(),
      marketingConsentedAt: z.date().nullable(),
      capturedAt: z.date(),
    })
    .nullable(),
});
export type WorkspaceAcquisitionDto = z.infer<typeof WorkspaceAcquisitionDtoSchema>;

export const WorkspaceActivationDtoSchema = z.object({
  onboardingStep: z.enum(ONBOARDING_STEPS),
  ownRecordCreated: z.boolean(),
  firstValue: z.object({
    setupCompletedAt: z.date().nullable(),
    wizardCompletedAt: z.date().nullable(),
    agentFirstCallAt: z.date().nullable(),
    firstChannelConnectedAt: z.date().nullable(),
    channelSkippedAt: z.date().nullable(),
    inviteSentAt: z.date().nullable(),
    inviteAcceptedAt: z.date().nullable(),
    paidAt: z.date().nullable(),
    firstModelChangeAt: z.date().nullable(),
    firstRecordCreatedAt: z.date().nullable(),
  }),
  imports: z.object({ lastAt: z.date().nullable(), lastUnrecordedAt: z.date().nullable() }),
  agentLastCallAt: z.date().nullable(),
  active: z.boolean(),
  activeSince: z.date().nullable(),
  notActiveBecause: z.enum(NOT_ACTIVE_REASONS).nullable(),
});
export type WorkspaceActivationDto = z.infer<typeof WorkspaceActivationDtoSchema>;

export const WorkspaceBillingUsageDtoSchema = z.object({
  companyId: z.uuid(),
  workspaceLabel: z.string(),
  ownerEmail: z.string().nullable(),
  ownerFirstName: z.string().nullable(),
  ownerLanguage: z.string().nullable(),
  createdAt: z.date(),
  deletedAt: z.date().nullable(),
  seats: z.object({
    count: z.number().int().min(0),
    coverage: BillingUsageCoverageDtoSchema,
    users: z.array(BillingUsageSeatDtoSchema).optional(),
  }),
  channels: z.object({
    peak: z.number().int().min(0),
    peakAt: z.date().nullable(),
    coverage: BillingUsageCoverageDtoSchema,
    items: z.array(BillingUsageChannelDtoSchema).optional(),
  }),
  current: z.object({
    activeSeats: z.number().int().min(0),
    connectedChannels: z.number().int().min(0),
  }),
  subscription: WorkspaceSubscriptionDtoSchema.nullable(),
  acquisition: WorkspaceAcquisitionDtoSchema.nullable().optional(),
  activation: WorkspaceActivationDtoSchema.nullable().optional(),
});
export type WorkspaceBillingUsageDto = z.infer<typeof WorkspaceBillingUsageDtoSchema>;

const FirstStepsDtoSchema = z.object({
  accountsWithoutWorkspace: z.object({ total: z.number().int().min(0), confirmed: z.number().int().min(0) }).nullable(),
  workspacesOpened: z.number().int().min(0),
  deletedSince: z.number().int().min(0),
  standing: z.array(z.object({ step: z.enum(ONBOARDING_STEPS), workspaces: z.number().int().min(0) })),
  ownRecordCreated: z.number().int().min(0),
  channelConnected: z.number().int().min(0),
  agentConnected: z.number().int().min(0),
  paid: z.number().int().min(0),
});

export const OperatorBillingUsageDtoSchema = z.object({
  month: BillingUsageMonthSchema,
  from: z.date(),
  to: z.date(),
  monthComplete: z.boolean(),
  recordingStartedAt: z.date().nullable(),
  subscriptions: z.object({
    workspaces: z.number().int().min(0),
    paying: z.number().int().min(0),
    groups: z.array(
      z.object({
        billing: z.enum(BILLING_SOURCES),
        plan: z.enum(SubscriptionPlan),
        status: z.enum(SubscriptionStatus),
        trialEnded: z.boolean(),
        workspaces: z.number().int().min(0),
        activeSeats: z.number().int().min(0),
      }),
    ),
  }),
  firstSteps: FirstStepsDtoSchema,
  workspaces: z.array(WorkspaceBillingUsageDtoSchema),
});
export type OperatorBillingUsageDto = z.infer<typeof OperatorBillingUsageDtoSchema>;
