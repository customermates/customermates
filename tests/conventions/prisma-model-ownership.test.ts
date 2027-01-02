import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import {
  type ModelOwners,
  foreignWriteFindings,
  modelOwnerFindings,
  prismaModels,
  prismaWrites,
} from "./rules/prisma-writes";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, readSourceText, repoFiles } from "./walk";

const SCANNED = ["app", "components", "core", "ee", "features", "prisma", "scripts", "workflows"];
const FILLS_A_LOCAL_DATABASE =
  /^(prisma\/seeds\/|scripts\/(agent-e2e\/|mint-local-session\.ts|record-scale(-engine)?-local\.ts))/;

const OWNERS: ModelOwners = {
  AccountActivity: "ee/messaging/persistence/prisma-connected-account.repository.ts",
  AdAttribution: "features/user/prisma-user.repository.ts",
  AdConversionUpload: "ee/operator/prisma-ad-conversion-upload.repository.ts",
  AgentApproval: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentConversation: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentCreditAdjustment: "ee/operator/prisma-operator.repository.ts",
  AgentJob: "features/agent-jobs/prisma-agent-job.repository.ts",
  AgentMessage: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentProviderKey: "ee/agent-keys/prisma-agent-provider-key.repository.ts",
  AgentRunLease: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentRunner: "features/agent-runners/prisma-agent-runner.repository.ts",
  AgentRunRound: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentToolReceipt: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentTurnRequest: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentUiCommandResult: "ee/agent-chat/prisma-agent-chat.repository.ts",
  AgentUsageEvent: "ee/agent-chat/prisma-agent-chat.repository.ts",
  Apikey: "features/auth/better-auth.ts",
  ApiRateLimitWindow: "ee/subscription/prisma-api-rate-limit.repository.ts",
  AuthAccount: "features/auth/better-auth.ts",
  AuthSession: "features/auth/better-auth.ts",
  AutomationRule: "features/automation-rules/prisma-automation-rule.repository.ts",
  AutomationRuleRun: "features/automation-rules/prisma-automation-rule.repository.ts",
  AuthUser: "features/user/prisma-user.repository.ts",
  AuthVerification: "features/auth/auth.service.ts",
  BillingUsageInterval: "features/billing-usage/prisma-billing-usage.repository.ts",
  BillingUsageWorkspace: "features/billing-usage/prisma-billing-usage.repository.ts",
  Booking: "ee/calendar/prisma-booking.repository.ts",
  BookingLink: "ee/calendar/prisma-booking.repository.ts",
  BookingLinkHost: "ee/calendar/prisma-booking.repository.ts",
  CompanyBrand: "features/workspace-brand/prisma-workspace-brand.repository.ts",
  Calendar: "ee/calendar/prisma-calendar.repository.ts",
  CalendarEvent: "ee/calendar/prisma-calendar.repository.ts",
  CalendarEventRecordLink: "ee/calendar/prisma-calendar-event-link.repository.ts",
  CalendarSubscription: "features/planner/prisma-calendar-subscription.repository.ts",
  Company: "features/company/prisma-company.repository.ts",
  CompanyFunnelEvent: "features/onboarding-funnel/prisma-onboarding-funnel.repository.ts",
  CompanySignupSource: "features/company/prisma-company.repository.ts",
  ConnectedAccount: "ee/messaging/persistence/prisma-connected-account.repository.ts",
  ConversionEvent: "features/company/prisma-company.repository.ts",
  CrmRecord: "features/records/prisma-record.repository.ts",
  DataView: "features/data-view/prisma-data-view.repository.ts",
  DataViewHidden: "features/data-view/prisma-data-view.repository.ts",
  DataViewRoleShare: "features/data-view/prisma-data-view.repository.ts",
  DeletedRecordList: "features/records/prisma-deleted-record-source.repository.ts",
  DeletedRecordReader: "features/records/prisma-deleted-record-source.repository.ts",
  DocsChunk: [],
  DocsSection: "features/mcp-tools/prisma-docs-section.repository.ts",
  EventLog: "features/event/prisma-event-log.repository.ts",
  HostedAiPlatformReservation: "ee/agent-chat/prisma-agent-chat.repository.ts",
  HostedAiPlatformUsage: "ee/agent-chat/prisma-agent-chat.repository.ts",
  HostedAiPlatformWorkspaceHold: "ee/agent-chat/prisma-agent-chat.repository.ts",
  HostedAiPlatformWorkspaceUsage: "ee/agent-chat/prisma-agent-chat.repository.ts",
  IncomingWebhook: "features/incoming-webhook/prisma-incoming-webhook.repository.ts",
  IncomingWebhookDelivery: "features/incoming-webhook/prisma-incoming-webhook.repository.ts",
  InviteToken: "features/company/prisma-company.repository.ts",
  MessagingDraftSend: "ee/messaging/persistence/prisma-messaging.repository.ts",
  MessagingFolderPassMessage: "ee/messaging/persistence/prisma-connected-account.repository.ts",
  MessagingInboundEvent: "ee/messaging/persistence/prisma-unipile-webhook.repository.ts",
  MessagingMessage: "ee/messaging/persistence/prisma-messaging.repository.ts",
  MessagingThread: "ee/messaging/persistence/prisma-messaging.repository.ts",
  MessagingThreadParticipant: "ee/messaging/persistence/prisma-messaging.repository.ts",
  MessagingThreadRecordLink: "ee/messaging/thread-records/prisma-thread-records.repository.ts",
  Notification: "features/notifications/prisma-notification.repository.ts",
  NotificationPause: "features/notifications/prisma-notification-pause.repository.ts",
  NotificationPreference: "features/notifications/prisma-notification.repository.ts",
  OauthAccessToken: "features/auth/better-auth.ts",
  OauthApplication: "features/auth/better-auth.ts",
  OauthConsent: "features/auth/auth.service.ts",
  OperatorAuditEvent: "ee/operator/prisma-operator.repository.ts",
  P13n: "features/p13n/prisma-p13n.repository.ts",
  Passkey: "features/passkey/prisma-passkey.repository.ts",
  PasskeySession: "features/passkey/prisma-passkey.repository.ts",
  PostalCode: "features/addresses/postal-codes/prisma-postal-code.repository.ts",
  PostalCodeCountry: "features/addresses/postal-codes/prisma-postal-code.repository.ts",
  PublicForm: "features/public-form/prisma-public-form.repository.ts",
  PublicFormSubmission: "features/public-form/prisma-public-form.repository.ts",
  PublicViewLink: "features/public-link/prisma-public-link.repository.ts",
  RecordAssignment: "features/records/prisma-record.repository.ts",
  RecordConfirmationRule: "features/record-confirmation/prisma-record-confirmation.repository.ts",
  RecordEventMatch: "features/records/prisma-record.repository.ts",
  RecordEventSubscription: "features/records/prisma-record-event-subscription.repository.ts",
  RecordFieldDefinition: "features/records/prisma-record.repository.ts",
  RecordFile: "features/records/prisma-record-file.repository.ts",
  RecordFileChunk: "features/records/prisma-record-file.repository.ts",
  RecordFileContent: "core/storage/prisma-file-content.repository.ts",
  RecordIdentity: "features/records/prisma-record.repository.ts",
  RecordIdentityKey: "features/records/prisma-record.repository.ts",
  RecordIdentityLink: "features/records/prisma-record.repository.ts",
  RecordLink: "features/records/prisma-record.repository.ts",
  RecordMutationReceipt: "features/records/prisma-record.repository.ts",
  RecordOperation: "features/records/prisma-record.repository.ts",
  RecordRelationshipDefinition: "features/records/prisma-record.repository.ts",
  RecordSchemaRevision: "features/records/prisma-record.repository.ts",
  RecordSchemaState: "features/records/prisma-record.repository.ts",
  RecordStageRow: "features/records/prisma-record.repository.ts",
  RecordTypeDefinition: "features/records/prisma-record.repository.ts",
  RecordTypeGrant: "features/records/prisma-record.repository.ts",
  RecordValue: "features/records/prisma-record.repository.ts",
  RecordValueDependency: "features/records/prisma-record.repository.ts",
  RolePermission: "features/role/prisma-role.repository.ts",
  Routine: "ee/routines/prisma-routine.repository.ts",
  RoutineRun: "ee/routines/prisma-routine.repository.ts",
  SearchCatalogEntry: "features/command-palette/prisma-search-catalog.repository.ts",
  Subscription: "features/company/prisma-company.repository.ts",
  TrashItem: "features/trash/prisma-trash.repository.ts",
  User: "features/user/prisma-user.repository.ts",
  UserRole: "features/role/prisma-role.repository.ts",
  Webhook: "features/webhook/prisma-webhook.repository.ts",
  WebhookDelivery: "features/webhook/prisma-webhook-delivery.repository.ts",
  Widget: "features/widget/prisma-widget.repository.ts",
  WikiIndexSchedule: "features/wiki/prisma-wiki-section.repository.ts",
  WikiKnowledgeGap: "features/wiki/prisma-wiki-knowledge-gap.repository.ts",
  WikiPage: "features/wiki/prisma-wiki-page.repository.ts",
  WikiPageChunk: [],
  WikiPageProposal: "features/wiki/prisma-wiki-page-proposal.repository.ts",
  WikiPageSection: "features/wiki/prisma-wiki-section.repository.ts",
  WikiPageLink: "features/wiki/prisma-wiki-graph.repository.ts",
  WikiGraphLayout: "features/wiki/prisma-wiki-graph.repository.ts",
  WikiSourceDocument: "ee/wiki-crawl/prisma-wiki-website-crawl.repository.ts",
  WikiWebsiteCrawl: "ee/wiki-crawl/prisma-wiki-website-crawl.repository.ts",
  WorkspaceSetup: "ee/workspace-setup/prisma-workspace-setup.repository.ts",
};

const models = prismaModels(readSourceText("prisma/schema.prisma"));

const writes = () =>
  repoFiles(SCANNED, /\.(ts|tsx|mjs)$/)
    .filter((file) => !isTestPath(file) && !FILLS_A_LOCAL_DATABASE.test(file))
    .flatMap((file) => prismaWrites(file, models));

describe("Prisma model ownership", () => {
  it("names the one file that writes each model", () => {
    expect(problemsOf(modelOwnerFindings(models, OWNERS))).toEqual([]);
  });

  it(
    "writes each model only from its owning repository",
    () => {
      const found = writes();
      expect(found.length).toBeGreaterThan(200);
      expect(
        problemsOf(foreignWriteFindings(found, OWNERS)),
        "Move the write into the owning repository and inject it through its port",
      ).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
