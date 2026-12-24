import type { InteractorFailureKind } from "./interactor-outcome";

import { z } from "zod";

import { CustomErrorCode } from "./validation.types";

export const FAILURE_KIND_BY_CODE: Partial<Record<CustomErrorCode, InteractorFailureKind>> = {
  notAuthenticated: "authentication",
  recordFileLinkInvalid: "authentication",

  demoMode: "authorization",
  emailVerificationRequired: "authorization",
  insufficientPermissions: "authorization",
  permissionDenied: "authorization",
  roleExceedsOwnPermissions: "authorization",
  roleSelfEditForbidden: "authorization",
  userInactive: "authorization",

  automationRuleNotFound: "not_found",
  calendarEventNotFound: "not_found",
  calendarNotFound: "not_found",
  connectedAccountNotFound: "not_found",
  messageNotFound: "not_found",
  recordFileNotFound: "not_found",
  roleNotFound: "not_found",
  routineNotFound: "not_found",
  threadNotFound: "not_found",
  unipileResourceNotFound: "not_found",
  userNotFound: "not_found",
  webhookDeliveryNotFound: "not_found",
  webhookNotFound: "not_found",
  widgetNotFound: "not_found",
  wikiPageNotFound: "not_found",
  workspaceSetupNotFound: "not_found",

  automationRuleLimitReached: "conflict",
  channelAlreadyLinked: "conflict",
  draftAlreadySent: "conflict",
  draftChanged: "conflict",
  draftRecipientsChanged: "conflict",
  draftSendInProgress: "conflict",
  draftSendOutcomeUnknown: "conflict",
  draftTargetMismatch: "conflict",
  operatorConflict: "conflict",
  planMemberLimitReached: "conflict",
  planRecordLimitReached: "conflict",
  planSeatSwapUnavailable: "conflict",
  planWebhooksNotIncluded: "conflict",
  recordFileAlreadyUploaded: "conflict",
  roleAccessPresetInUse: "conflict",
  roleNameTaken: "conflict",
  roleSystemImmutable: "conflict",
  storageQuotaExceeded: "conflict",
  storageQuotaExceededTopPlan: "conflict",
  unipileAccountRestricted: "conflict",
  unipileDisconnectedAccount: "conflict",
  unipileFeatureUnavailable: "conflict",
  unipileMessagingUnavailable: "conflict",
  unipileProviderRejected: "conflict",
  unipileUnknown: "conflict",
  webhookDeliveryInProgress: "conflict",
  webhookDisabled: "conflict",
  wikiGuideExists: "conflict",
  wikiNotEmpty: "conflict",
  wikiPageConflict: "conflict",
  workspaceSetupConflict: "conflict",

  apiRateLimitReached: "rate_limit",
  serviceBusy: "rate_limit",
  unipileRateLimit: "rate_limit",

  recordTransactionEnded: "unavailable",
  unipileProviderError: "unavailable",
  unipileReadTimeout: "unavailable",
  unipileRequestTimeout: "unavailable",
  unipileSendOutcomeUnknown: "unavailable",
  unipileSendUnconfirmed: "unavailable",
  unipileServiceUnavailable: "unavailable",
};

export const RETRYABLE_FAILURE_CODES: ReadonlySet<CustomErrorCode> = new Set([
  CustomErrorCode.serviceBusy,
  CustomErrorCode.unipileProviderError,
  CustomErrorCode.unipileRateLimit,
  CustomErrorCode.unipileReadTimeout,
  CustomErrorCode.unipileServiceUnavailable,
]);

export const SerializedIssueParamsSchema = z.object({ entitlement: z.string().optional() });
