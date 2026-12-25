import { z } from "zod";

import { formatDatesInResponse, runInteractor, toonResult } from "./utils";
import { READ } from "./mcp-tool";

import { BillingUsageMonthSchema, GetOperatorBillingUsageSchema } from "@/ee/operator/billing-usage.schema";
import { getGetOperatorBillingUsageInteractor } from "@/core/di";

const GetOperatorUsageSchema = GetOperatorBillingUsageSchema.extend({
  month: BillingUsageMonthSchema.describe("Calendar month as YYYY-MM, evaluated in UTC, e.g. 2026-09"),
  companyId: z
    .uuid()
    .optional()
    .describe(
      "The workspaces[].companyId of one workspace from the summary, which returns that workspace with per-user and per-channel detail; omit for the summary of every workspace that existed in the month",
    ),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe(
      "Why this usage is read, in one sentence, e.g. 'Monthly invoice for September'. Stored with the audit event of this read; with a companyId the workspace's owner sees it in the workspace's activity log",
    ),
});

const GetOperatorUsageOutputSchema = z.looseObject({
  month: z.string(),
  from: z.string(),
  to: z.string(),
  monthComplete: z.boolean(),
  subscriptions: z.looseObject({ workspaces: z.number(), paying: z.number() }),
  workspaces: z.array(
    z.looseObject({ companyId: z.string(), workspaceLabel: z.string(), ownerEmail: z.string().nullable() }),
  ),
});

export const getOperatorUsageTool = {
  name: "get_operator_usage",
  title: "Get operator billing usage",
  description:
    "Returns billable usage per workspace for one calendar month (UTC), or how many workspaces pay and on which plan and billing; available to platform operators only. " +
    "Required: month (YYYY-MM). Optional: reason (why the usage is read) and companyId (one workspace; omit for all). Every read writes one audit event with the operator, the workspace or all workspaces, the reason and the time. " +
    "Each workspace carries companyId (the unique key), workspaceLabel (the workspace name, otherwise the owner email with the first eight characters of companyId, or the short ID when no owner exists), ownerEmail (the owner: active users first, then system roles, then the oldest; null when no owner exists or the workspace was deleted), ownerFirstName and ownerLanguage (the display language the owner chose; system when the owner follows the browser). " +
    "seats.count counts every user who was active at any time in the month, for the full month; channels.peak is the highest number of messaging channels connected at the same time, reached at channels.peakAt; current holds active seats and connected channels right now. " +
    "subscription holds the workspace's subscription right now, not as it was in the month: plan, status, billing (lemonSqueezy when Lemon Squeezy bills it, manual for contracts billed outside it, such as enterprise), quantity, trialEndDate, currentPeriodEnd, enterpriseAgentCreditsPerUser, trialEnded (true when status is trial and trialEndDate has passed: the status stays trial, the workspace is on the Free plan) and effectivePlan (the plan in force now, free after an ended trial); null for a deleted workspace or one without a subscription. " +
    "subscriptions summarizes the listed workspaces: workspaces with a subscription, paying (status active; trials, pastDue, unPaid, cancelled and expired are not counted) and groups by billing, plan, status and trialEnded with workspace and active seat counts (count a running trial only where trialEnded is false); the current month reflects today's customers. " +
    "firstSteps shows how far the workspaces opened in the month have come by now: accountsWithoutWorkspace (logins created in the month that neither own nor belong to a workspace, also not as somebody who left it or whose request to join ended; an invited member whose workspace was deleted since still counts: total, and confirmed with a verified email; null with a companyId), workspacesOpened, deletedSince, standing (the workspaces that still exist by onboardingStep), ownRecordCreated, channelConnected, agentConnected and paid (how many of the workspaces that still exist ever reached each). " +
    "With a companyId, seats.users lists each user with name, email, role, addedAt and deactivatedAt, and channels.items lists each channel with provider, identifier, connectedAt and disconnectedAt. " +
    "acquisition holds signupTemplate, lastPageBeforeSignup (the last same-site page path before the signup form, recorded without a cookie), campaign (source, medium, campaign, content and term from the utm parameters of the signup link or of the same-site page the visitor came from, recorded on the server without a cookie; null when the link carried none), teamSize (the owner's answer at signup: solo, small for 2 to 5, medium for 6 to 20, large for more than 20; null when not asked), businessEmail (the owner's address is not at a free mail provider), company (businessEmail and either a team size above solo or a second member), discovery (the owner's optional answer to how they found Customermates: choice and detail, choice null when skipped, discovery null when the question was not asked) and consentedSource (job, landingPath, referrerHost, utm fields and marketingConsentedAt, stored only with marketing consent; null without it). " +
    "activation holds onboardingStep (where the owner's onboarding stands: opened, the question pages workWith, purpose, mainSteps and charge, followUps, plan, build, invite, channel or finished; the furthest question page is recorded without the answers since December 2026, a workspace that stopped there earlier shows as opened), ownRecordCreated (a record was created after the setup had added its example records), firstValue (setupCompletedAt, wizardCompletedAt, agentFirstCallAt, firstChannelConnectedAt, channelSkippedAt (the owner skipped the channel step in onboarding), inviteSentAt (first invitation email), inviteAcceptedAt (first member who joined after the owner), paidAt (first time a Lemon Squeezy subscription became active), firstModelChangeAt, firstRecordCreatedAt (example records of the setup count); null while not reached; agentFirstCallAt falls back to the first agent record write for workspaces created before first agent requests were recorded), imports (lastAt: the latest import of records by a member or agent, recorded since 14 October 2026, without the example records of the setup; lastUnrecordedAt: up to that day, the latest time at which two records were created within one second, so probably an import; null does not prove that nothing was imported before), agentLastCallAt (the latest MCP request of any agent, to the hour; reads count, so an agent-only workspace shows here although no member opened the app) and the active workspace definition: active is true when setup is completed (workspace setup or the owner's onboarding wizard), an agent or a channel is connected, and a member or agent changed a record or the data model in days 8 to 14 after creation; activeSince is the date all three held, otherwise notActiveBecause is setupNotCompleted, noAgentOrChannelConnected, secondWeekNotReached or noChangeInSecondWeek. acquisition and activation are null for a deleted workspace. " +
    "coverage.complete is false when the month predates the recorded history (coverage.recordedFrom) or some times are inexact (coverage.inexactTimes, *Exact false); such numbers are incomplete. " +
    "Workspaces deleted after recording started keep their history and carry deletedAt; those deleted before recordingStartedAt are missing. Read-only.",
  annotations: READ,
  inputSchema: GetOperatorUsageSchema,
  outputSchema: GetOperatorUsageOutputSchema,
  execute: (params: z.infer<typeof GetOperatorUsageSchema>) =>
    runInteractor(getGetOperatorBillingUsageInteractor().invoke(params), (data) =>
      toonResult(formatDatesInResponse(data)),
    ),
};
