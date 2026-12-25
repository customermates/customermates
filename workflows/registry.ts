import { runAgentTurn } from "./agent-turn";
import { backfillConnectedAccount, sweepEmailPresence } from "./backfill-connected-account";
import { beginScheduledJobs } from "./begin-scheduled-jobs";
import { crawlWikiWebsite } from "./crawl-wiki-website";
import { deliverWebhook } from "./deliver-webhook";
import { indexDocsChunks } from "./index-docs-chunks";
import { indexRecordFiles } from "./index-record-files";
import { indexSearchCatalog } from "./index-search-catalog";
import { indexWikiPages } from "./index-wiki-pages";
import { loadPostalCodes } from "./load-postal-codes";
import { normalizePhoneIdentities } from "./normalize-phone-identities";
import { reconcileRoutineRuns } from "./reconcile-routine-runs";
import { runAgentJob } from "./run-agent-job";
import { runAutomationRule } from "./run-automation-rule";
import { runRoutine } from "./run-routine";
import { providerAvatarOperation } from "./provider-avatar-operation";
import { recordOperation } from "./record-operation";
import { processEvents } from "./process-events";
import { purgeTrash } from "./purge-trash";
import { purgeRecordFiles } from "./purge-record-files";
import { purgeCompanyFiles } from "./purge-company-files";
import { reconcileBillingUsage } from "./reconcile-billing-usage";
import { reviewWebhookOwners } from "./review-webhook-owners";
import { buildWorkspaceSetup, planWorkspaceSetup } from "./workspace-setup";

export const WORKFLOW_REGISTRY = {
  "agent-turn": runAgentTurn,
  "backfill-connected-account": backfillConnectedAccount,
  "begin-scheduled-jobs": beginScheduledJobs,
  "crawl-wiki-website": crawlWikiWebsite,
  "deliver-webhook": deliverWebhook,
  "index-docs-chunks": indexDocsChunks,
  "index-record-files": indexRecordFiles,
  "index-search-catalog": indexSearchCatalog,
  "index-wiki-pages": indexWikiPages,
  "load-postal-codes": loadPostalCodes,
  "normalize-phone-identities": normalizePhoneIdentities,
  "reconcile-routine-runs": reconcileRoutineRuns,
  "run-agent-job": runAgentJob,
  "run-automation-rule": runAutomationRule,
  "run-routine": runRoutine,
  "record-operation": recordOperation,
  "provider-avatar-operation": providerAvatarOperation,
  "process-events": processEvents,
  "purge-trash": purgeTrash,
  "purge-record-files": purgeRecordFiles,
  "purge-company-files": purgeCompanyFiles,
  "reconcile-billing-usage": reconcileBillingUsage,
  "review-webhook-owners": reviewWebhookOwners,
  "sweep-email-presence": sweepEmailPresence,
  "plan-workspace-setup": planWorkspaceSetup,
  "build-workspace-setup": buildWorkspaceSetup,
} as const;

export type WorkflowId = keyof typeof WORKFLOW_REGISTRY;

export type WorkflowPayload<TId extends WorkflowId> = Parameters<(typeof WORKFLOW_REGISTRY)[TId]>[0];
