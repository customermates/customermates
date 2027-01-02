import { Resource } from "@/generated/prisma";
import { GetRecordActivityPresentationInteractor } from "@/features/activities/get-record-activity-presentation.interactor";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { GetRecordActivitiesInteractor } from "@/features/activities/get-record-activities.interactor";
import { GetTrashedRecordActivitiesInteractor } from "@/features/activities/get-trashed-record-activities.interactor";
import { TrashedRecordAccess } from "@/features/trash/trashed-record-access";
import { PrismaRecordActivitiesRepo } from "@/features/activities/prisma-record-activities.repository";
import { PrismaMessagingActivitiesRepo } from "@/ee/messaging/activities/prisma-messaging-activities.repository";
import { MessagingActivitySourceService } from "@/ee/messaging/activities/messaging-activity-source.service";
import { messagingActivityIndex } from "@/ee/messaging/activities/messaging-activity-index";
import { SearchChannelCandidatesInteractor } from "@/ee/messaging/inbox/search-channel-candidates.interactor";
import { RoutineAdmission } from "@/ee/routines/routine-admission";
import { ManageDataViewsInteractor } from "@/features/data-view/manage-data-views.interactor";
import { ResetDataViewStateInteractor } from "@/features/data-view/reset-data-view-state.interactor";
import { CountPendingMembersInteractor } from "@/features/user/count-pending-members.interactor";
import { CheckRecordIdentityInteractor } from "@/features/records/check-record-identity.interactor";
import { GetIdentityRecordChoicesInteractor } from "@/features/records/get-identity-record-choices.interactor";
import { GetRecordNavigationInteractor } from "@/features/records/get-record-navigation.interactor";
import { GetCommandCatalogInteractor } from "@/features/command-palette/get-command-catalog.interactor";
import { ResolveCommandInteractor } from "@/ee/command-resolver/resolve-command.interactor";
import { PrismaSearchCatalogRepo } from "@/features/command-palette/prisma-search-catalog.repository";
import { SearchCommandCatalogInteractor } from "@/features/command-palette/search-command-catalog.interactor";
import { SearchCatalogIndexDispatcher } from "@/ee/wiki-retrieval/search-catalog-index-dispatcher";
import { SearchCatalogIndexService } from "@/ee/wiki-retrieval/search-catalog-index.service";
import { GetRecordPresentationInteractor } from "@/features/records/get-record-presentation.interactor";
import { PrismaRecordEventSubscriptionRepo } from "@/features/records/prisma-record-event-subscription.repository";
import { ProcessDueEventsInteractor } from "@/features/event/process-due-events.interactor";
import { ProcessEventInteractor } from "@/features/event/process-event.interactor";
import { ProviderAvatarService } from "@/features/records/provider-avatar.service";
import { synchronizeKnownAvatars } from "@/ee/messaging/ingest/known-avatar";
import { PrismaRecordRecipientRepo } from "@/features/records/prisma-record-recipient.repository";
import { PrismaWebhookAdmissionRepo } from "@/features/webhook/prisma-webhook-admission.repository";
import { AdvanceProviderAvatarInteractor } from "@/features/records/advance-provider-avatar.interactor";
import { FailRecordOperationInteractor } from "@/features/records/fail-record-operation.interactor";
import { AdvanceSystemRecordOperationInteractor } from "@/features/records/advance-system-record-operation.interactor";
import { EventAdmissionGroup } from "@/features/event/event-admission-group";
import type { EventAdmission } from "@/features/event/event-admission";
import { RecordHistoryReader } from "@/features/records/record-history-reader";
import { RecordIdentityReader } from "@/features/records/record-identity-reader";
import { RecordRecipientReader } from "@/features/records/record-recipient-reader";
import { RecordViewPolicy } from "@/features/records/record-view-policy";
import { ResolveRecordIdentitiesInteractor } from "@/features/records/resolve-record-identities.interactor";
import { StartChatRecordChannelRepo } from "@/features/records/start-chat-record-channel.repository";
import { SweepRecordDeliveriesInteractor } from "@/features/records/sweep-record-deliveries.interactor";
import { WebhookAdmission } from "@/features/webhook/webhook-admission";
import { WebhookTransportService } from "@/features/webhook/webhook-transport.service";
import { GetRecordWidgetInteractor } from "@/features/widget/get-record-widget.interactor";
import { UpsertRecordActivityWidgetInteractor } from "@/features/widget/upsert-record-activity-widget.interactor";
import { RecordActivityWidgetReader } from "@/features/widget/record-activity-widget-reader";
import { UpsertRecordWidgetInteractor } from "@/features/widget/upsert-record-widget.interactor";
import { SaveWidgetInteractor } from "@/features/widget/save-widget.interactor";
import { RecordWidgetReader } from "@/features/widget/record-widget-reader";
import { WidgetDtoReader } from "@/features/widget/widget-dto-reader";
import { PreviewRecordWidgetInteractor } from "@/features/widget/preview-record-widget.interactor";
import { RecordCalendarWidgetReader } from "@/features/widget/record-calendar-widget-reader";
import { RecordMapWidgetReader } from "@/features/widget/record-map-widget-reader";
import { UpsertRecordCalendarWidgetInteractor } from "@/features/widget/upsert-record-calendar-widget.interactor";
import { UpsertRecordMapWidgetInteractor } from "@/features/widget/upsert-record-map-widget.interactor";
import { PreviewRecordCalendarWidgetInteractor } from "@/features/widget/preview-record-calendar-widget.interactor";
import { PreviewRecordMapWidgetInteractor } from "@/features/widget/preview-record-map-widget.interactor";
import { wikiWebsiteNetwork } from "@/ee/wiki-crawl/wiki-website-network";

import { GetCalendarByIdInteractor } from "@/ee/calendar/get-calendar-by-id.interactor";
import { GetCalendarEventByIdInteractor } from "@/ee/calendar/get-calendar-event-by-id.interactor";
import { GetCalendarEventsInteractor } from "@/ee/calendar/get-calendar-events.interactor";
import { GetCalendarsInteractor } from "@/ee/calendar/get-calendars.interactor";
import { PrismaCalendarEventsRepo } from "@/ee/calendar/prisma-calendar-events.repository";
import { PrismaCalendarRepo } from "@/ee/calendar/prisma-calendar.repository";
import { resolveUserLocale } from "@/i18n/user-locale";
import { BookingAnnouncer } from "@/ee/calendar/booking-announcer";
import { BookingAvailability, type HostRunner } from "@/ee/calendar/booking-availability";
import { LiveBusyReader } from "@/ee/calendar/live-busy.reader";
import { ReadBookingImageInteractor } from "@/ee/calendar/read-booking-image.interactor";
import { BookingEventSync } from "@/ee/calendar/booking-event-sync";
import { CancelPublicBookingInteractor } from "@/ee/calendar/cancel-public-booking.interactor";
import { GetUpcomingBookingsInteractor } from "@/ee/calendar/get-upcoming-bookings.interactor";
import { ReadPublicBookingManageInteractor } from "@/ee/calendar/read-public-booking-manage.interactor";
import { ReadPublicBookingManageSlotsInteractor } from "@/ee/calendar/read-public-booking-manage-slots.interactor";
import { ReschedulePublicBookingInteractor } from "@/ee/calendar/reschedule-public-booking.interactor";
import { BusyTimeReader } from "@/ee/calendar/busy-time.reader";
import { CalendarEventWriter } from "@/ee/calendar/calendar-event-writer";
import { CancelMeetingInteractor } from "@/ee/calendar/cancel-meeting.interactor";
import { DeleteBookingLinkInteractor } from "@/ee/calendar/delete-booking-link.interactor";
import { GetBookingLinkByIdInteractor } from "@/ee/calendar/get-booking-link-by-id.interactor";
import { GetBookingLinksInteractor } from "@/ee/calendar/get-booking-links.interactor";
import { GetWorkspaceBookingLinksInteractor } from "@/ee/calendar/get-workspace-booking-links.interactor";
import { GetFreeSlotsInteractor } from "@/ee/calendar/get-free-slots.interactor";
import { GetMeetingOptionsInteractor } from "@/ee/calendar/get-meeting-options.interactor";
import { MeetingRecordService } from "@/ee/calendar/meeting-record.service";
import { PrismaBookingRepo } from "@/ee/calendar/prisma-booking.repository";
import { PrismaCalendarEventLinkRepo } from "@/ee/calendar/prisma-calendar-event-link.repository";
import { PrismaCalendarWriteAccessRepo } from "@/ee/calendar/prisma-calendar-write-access.repository";
import { PruneBookingsInteractor } from "@/ee/calendar/prune-bookings.interactor";
import { PublicBookingAccess } from "@/ee/calendar/public-booking-access";
import { ReadPublicBookingInteractor } from "@/ee/calendar/read-public-booking.interactor";
import { ReadPublicBookingSlotsInteractor } from "@/ee/calendar/read-public-booking-slots.interactor";
import { SaveBookingLinkInteractor } from "@/ee/calendar/save-booking-link.interactor";
import { ScheduleMeetingInteractor } from "@/ee/calendar/schedule-meeting.interactor";
import { SubmitPublicBookingInteractor } from "@/ee/calendar/submit-public-booking.interactor";
import { UpdateMeetingInteractor } from "@/ee/calendar/update-meeting.interactor";
import { BookingMailer } from "@/ee/calendar/booking-mailer";
import { CancelHostedBookingInteractor } from "@/ee/calendar/cancel-hosted-booking.interactor";
import { GetHostedBookingSlotsInteractor } from "@/ee/calendar/get-hosted-booking-slots.interactor";
import { HostedBookingAccess } from "@/ee/calendar/hosted-booking-access";
import { RescheduleHostedBookingInteractor } from "@/ee/calendar/reschedule-hosted-booking.interactor";
import { SendBookingRemindersInteractor } from "@/ee/calendar/send-booking-reminders.interactor";
import { PrismaConnectedAccountRepo } from "@/ee/messaging/persistence/prisma-connected-account.repository";
import { PrismaMessagingRepo } from "@/ee/messaging/persistence/prisma-messaging.repository";
import { PrismaUnipileWebhookRepo } from "@/ee/messaging/persistence/prisma-unipile-webhook.repository";
import { DeleteRoutineInteractor } from "@/ee/routines/delete-routine.interactor";
import { FailRoutineRunInteractor } from "@/ee/routines/fail-routine-run.interactor";
import { GetRoutineByIdInteractor } from "@/ee/routines/get-routine-by-id.interactor";
import { GetRoutineRunsInteractor } from "@/ee/routines/get-routine-runs.interactor";
import { GetRoutinesInteractor } from "@/ee/routines/get-routines.interactor";
import { PauseRoutineInteractor } from "@/ee/routines/pause-routine.interactor";
import { PrismaRoutineRepo } from "@/ee/routines/prisma-routine.repository";
import { RoutineTrashBlockers } from "@/ee/routines/routine-trash-blockers";
import { PruneRoutineRunsInteractor } from "@/ee/routines/prune-routine-runs.interactor";
import { ReconcileRoutineRunsInteractor } from "@/ee/routines/reconcile-routine-runs.interactor";
import { ReleaseOwnerRoutinesInteractor } from "@/ee/routines/release-owner-routines.interactor";
import { PrismaRoutineEventAccessRepo } from "@/ee/routines/prisma-routine-event-access.repository";
import { RunRoutineNowInteractor } from "@/ee/routines/run-routine-now.interactor";
import { StartRoutineRunInteractor } from "@/ee/routines/start-routine-run.interactor";
import { SweepDueRoutinesInteractor } from "@/ee/routines/sweep-due-routines.interactor";
import { UpsertRoutineInteractor } from "@/ee/routines/upsert-routine.interactor";
import { PrismaEventLogRepo } from "@/features/event/prisma-event-log.repository";
import { PrismaCompanyRepo } from "@/features/company/prisma-company.repository";
import { PrismaDataViewRepo } from "@/features/data-view/prisma-data-view.repository";
import { PrismaP13nRepo } from "@/features/p13n/prisma-p13n.repository";
import { RecordConfigurationService } from "@/features/records/record-configuration.service";
import { ConfigureRecordsProviderInteractor } from "@/features/records/configure-records-provider.interactor";
import { ApplyRecordConfigurationInteractor } from "@/features/records/apply-record-configuration.interactor";
import { RecordConfigurationWriter } from "@/features/records/record-configuration-writer";
import { WebhookPauseNotifier } from "@/features/webhook/webhook-pause-notifier";
import { WebhookOwnerGuard } from "@/features/webhook/webhook-owner-guard";
import { WebhookOwnerAccessListener } from "@/features/webhook/webhook-owner-access.listener";
import { WebhookOwnerReviewDispatcher } from "@/features/webhook/webhook-owner-review-dispatcher";
import { ReviewWebhookOwnersInteractor } from "@/features/webhook/review-webhook-owners.interactor";
import { PreviewRecordConfigurationInteractor } from "@/features/records/preview-record-configuration.interactor";
import { GetRecordModelInteractor } from "@/features/records/get-record-model.interactor";
import { DiscoverRecordTypesInteractor } from "@/features/records/discover-record-types.interactor";
import { GetRecordChoicesInteractor } from "@/features/records/get-record-choices.interactor";
import { GetRecordEditorInteractor } from "@/features/records/get-record-editor.interactor";
import { EmbeddedSublistReader } from "@/features/records/embedded-sublist-reader";
import { MutateRecordInteractor } from "@/features/records/mutate-record.interactor";
import { PreviewRecordDeletionInteractor } from "@/features/records/preview-record-deletion.interactor";
import { PrismaRecordRepo } from "@/features/records/prisma-record.repository";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordRepoOwners } from "@/features/records/record.repo";
import type { WidgetDtoReaders } from "@/features/widget/widget-dto-readers";
import { EntityTrashHandler } from "@/features/trash/entity-trash.handler";
import { EntityTrashVisibility } from "@/features/trash/entity-trash-visibility";
import { RecordTrashHandler } from "@/features/records/record-trash.handler";
import { ConfigurationTrashHandler } from "@/features/records/configuration-trash.handler";
import { PurgeExpiredTrashInteractor } from "@/features/trash/purge-expired-trash.interactor";
import { PurgeCompanyTrashInteractor } from "@/features/trash/purge-company-trash.interactor";
import { BeginScheduledJobsInteractor } from "@/features/scheduled-jobs/begin-scheduled-jobs.interactor";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { ReconcileBillingUsageInteractor } from "@/features/billing-usage/reconcile-billing-usage.interactor";
import { ReconcileWorkspaceBillingUsageInteractor } from "@/features/billing-usage/reconcile-workspace-billing-usage.interactor";
import { ConfigurationSystemPurge } from "@/features/records/configuration-system-purge";
import { ViewTrashBlockers } from "@/features/data-view/view-trash-blockers";
import { WidgetTrashBlockers } from "@/features/widget/widget-trash-blockers";
import { WikiPageTrashBlockers } from "@/features/wiki/wiki-page-trash-blockers";
import { PrismaTrashRepo } from "@/features/trash/prisma-trash.repository";
import type { TrashKindHandler } from "@/features/trash/trash-kind-handler";
import { QueryTrashInteractor } from "@/features/trash/query-trash.interactor";
import { RestoreTrashInteractor } from "@/features/trash/restore-trash.interactor";
import { PreviewTrashDeletionInteractor } from "@/features/trash/preview-trash-deletion.interactor";
import { DeleteTrashPermanentlyInteractor } from "@/features/trash/delete-trash-permanently.interactor";
import { EmptyTrashInteractor } from "@/features/trash/empty-trash.interactor";
import { GetTrashedRecordInteractor } from "@/features/trash/get-trashed-record.interactor";
import { QueryRecordMeasureInteractor } from "@/features/records/query-record-measure.interactor";
import { QueryRecordsInteractor } from "@/features/records/query-records.interactor";
import { GetRecordInteractor } from "@/features/records/get-record.interactor";
import { GetRecordHeadingInteractor } from "@/features/records/get-record-heading.interactor";
import { RecordAccessPolicy } from "@/features/records/record-access";
import { PermissionService } from "@/core/base/permission.service";
import { RecordCalculationService } from "@/features/records/record-calculation.service";
import { RecordTrashService } from "@/features/records/record-trash.service";
import { PreviewCalculationInteractor } from "@/features/records/preview-calculation.interactor";
import { DraftCalculationInteractor } from "@/ee/calculation-draft/draft-calculation.interactor";
import { SaveRecordDetailLayoutInteractor } from "@/features/records/save-record-detail-layout.interactor";
import { RecordDetailLayoutReader } from "@/features/records/record-detail-layout-reader";
import { ReadRecordDetailLayoutInteractor } from "@/features/records/read-record-detail-layout.interactor";
import { ResumeRecordOperationInteractor } from "@/features/records/resume-record-operation.interactor";
import { GetRecordOperationInteractor } from "@/features/records/get-record-operation.interactor";
import { CancelRecordOperationInteractor } from "@/features/records/cancel-record-operation.interactor";
import { RecordOperationService } from "@/features/records/record-operation.service";
import { RecordWriteService } from "@/features/records/record-write.service";
import type { FileStorageDriver } from "@/core/storage/file-storage-driver";
import { DatabaseFileStorageDriver } from "@/core/storage/database-file-storage.driver";
import { PrismaFileContentRepo } from "@/core/storage/prisma-file-content.repository";
import { RecordFileAttachmentService } from "@/features/records/record-file-attachment.service";
import { PrismaDeletedRecordSourceRepo } from "@/features/records/prisma-deleted-record-source.repository";
import { PrismaRecordFileRepo } from "@/features/records/prisma-record-file.repository";
import { S3FileStorageDriver, s3FileStorageConfig } from "@/core/storage/s3-file-storage.driver";
import { VercelBlobFileStorageDriver, vercelBlobClient } from "@/core/storage/vercel-blob-file-storage.driver";
import { RecordFileLinks } from "@/features/record-files/record-file-links";
import { RecordFileQuotaService } from "@/features/record-files/record-file-quota.service";
import { RecordFileUploadService } from "@/features/record-files/record-file-upload.service";
import { RecordFileAccessService } from "@/features/record-files/record-file-access.service";
import { RecordFileGrantTenant } from "@/features/record-files/record-file-grant-tenant";
import { frameAncestorsPolicy } from "@/core/config/environment";
import { CreateRecordFileUploadInteractor } from "@/features/record-files/create-record-file-upload.interactor";
import { UploadRecordFileContentInteractor } from "@/features/record-files/upload-record-file-content.interactor";
import { UploadRecordFileContentByGrantInteractor } from "@/features/record-files/upload-record-file-content-by-grant.interactor";
import { GetRecordFileInteractor } from "@/features/record-files/get-record-file.interactor";
import { DownloadRecordFileInteractor } from "@/features/record-files/download-record-file.interactor";
import { PreviewRecordFileInteractor } from "@/features/record-files/preview-record-file.interactor";
import { DownloadRecordFileByGrantInteractor } from "@/features/record-files/download-record-file-by-grant.interactor";
import { UploadRecordFileInteractor } from "@/features/record-files/upload-record-file.interactor";
import { AttachRecordFileInteractor } from "@/features/record-files/attach-record-file.interactor";
import { RenameRecordFileInteractor } from "@/features/record-files/rename-record-file.interactor";
import { AgentChatFileService } from "@/ee/agent-chat/agent-chat-file.service";
import { AgentNativeFileLoader } from "@/ee/agent-chat/agent-native-file-loader";
import { CompleteAgentChatFileUploadInteractor } from "@/ee/agent-chat/complete-agent-chat-file-upload.interactor";
import { CreateAgentChatFileUploadInteractor } from "@/ee/agent-chat/create-agent-chat-file-upload.interactor";
import { GetFileStorageUsageInteractor } from "@/features/record-files/get-file-storage-usage.interactor";
import { PurgeExpiredRecordFilesInteractor } from "@/features/record-files/purge-expired-record-files.interactor";
import { PurgeCompanyRecordFilesInteractor } from "@/features/record-files/purge-company-record-files.interactor";
import { NormalizePhoneIdentitiesInteractor } from "@/features/records/normalize-phone-identities.interactor";
import { NormalizeCompanyPhoneIdentitiesInteractor } from "@/features/records/normalize-company-phone-identities.interactor";
import { PurgeCompanyFileObjectsInteractor } from "@/features/record-files/purge-company-file-objects.interactor";
import { ReadRecordFileInteractor } from "@/features/record-files/read-record-file.interactor";
import { recordFileChunkWireLength } from "@/features/mcp-tools/record-file-chunk-length";
import { PrismaRoleRepo } from "@/features/role/prisma-role.repository";
import { PrismaUserRepo } from "@/features/user/prisma-user.repository";
import { PrismaWebhookDeliveryRepo } from "@/features/webhook/prisma-webhook-delivery.repository";
import { PrismaWebhookRepo } from "@/features/webhook/prisma-webhook.repository";
import { PrismaWidgetRepo } from "@/features/widget/prisma-widget.repository";
import { PrismaWikiPageRepo } from "@/features/wiki/prisma-wiki-page.repository";
import { PrismaWikiPageProposalRepo } from "@/features/wiki/prisma-wiki-page-proposal.repository";
import { PrismaWikiSectionRepo } from "@/features/wiki/prisma-wiki-section.repository";
import { PrismaWikiKnowledgeGapRepo } from "@/features/wiki/prisma-wiki-knowledge-gap.repository";
import { PrismaWikiGraphRepo } from "@/features/wiki/prisma-wiki-graph.repository";
import { BackgroundTaskService } from "@/core/utils/background-task.service";
import { MessagingService } from "@/ee/messaging/messaging.service";
import { IngestUnipileWebhookInteractor } from "@/ee/messaging/webhooks/ingest-unipile-webhook.interactor";
import { EntitlementService } from "@/ee/subscription/entitlement.service";
import { PlanLimitsService } from "@/ee/subscription/plan-limits.service";
import { FreePlanPauseService } from "@/ee/subscription/free-plan-pause.service";
import { GetPlanPauseStateInteractor } from "@/ee/subscription/get-plan-pause-state.interactor";
import { PaidSeatQuantitySync } from "@/ee/subscription/paid-seat-quantity-sync";
import { SwapFreePlanSeatInteractor } from "@/ee/subscription/swap-free-plan-seat.interactor";
import { SyncFreePlanPausesInteractor } from "@/ee/subscription/sync-free-plan-pauses.interactor";
import { GetPlanFitInteractor } from "@/ee/subscription/get-plan-fit.interactor";
import { GetPlanUsageInteractor } from "@/ee/subscription/get-plan-usage.interactor";
import { ApiRateLimitService } from "@/ee/subscription/api-rate-limit.service";
import { IntegrationRequestLimiter } from "@/ee/subscription/integration-request-limiter";
import { PrismaApiRateLimitRepo } from "@/ee/subscription/prisma-api-rate-limit.repository";
import { PrismaPlanUsageRepo } from "@/ee/subscription/prisma-plan-usage.repository";
import { SubscriptionService } from "@/ee/subscription/subscription.service";
import { WorkspacePlanService } from "@/ee/subscription/workspace-plan.service";
import { CaptureAdClickInteractor } from "@/features/acquisition/capture-ad-click.interactor";
import { DecideAdAttributionConsentInteractor } from "@/features/acquisition/decide-ad-attribution-consent.interactor";
import { PrismaOnboardingFunnelRepo } from "@/features/onboarding-funnel/prisma-onboarding-funnel.repository";
import { GetOnboardingJobChoiceInteractor } from "@/features/onboarding-funnel/get-onboarding-job-choice.interactor";
import { SelectOnboardingJobInteractor } from "@/features/onboarding-funnel/select-onboarding-job.interactor";
import { RecordAgentConnectedInteractor } from "@/features/onboarding-funnel/record-agent-connected.interactor";
import { RecordAgentFirstCallInteractor } from "@/features/onboarding-funnel/record-agent-first-call.interactor";
import { RecordDiscoveryAnswerInteractor } from "@/features/onboarding-funnel/record-discovery-answer.interactor";
import { RecordChannelSkippedInteractor } from "@/features/onboarding-funnel/record-channel-skipped.interactor";
import { NextAdAttributionCookieStore } from "@/features/acquisition/next/ad-attribution-cookie";
import { ReadAdAttributionConsentInteractor } from "@/features/acquisition/read-ad-attribution-consent.interactor";
import { WithdrawAdAttributionInteractor } from "@/features/acquisition/withdraw-ad-attribution.interactor";
import { AuthService } from "@/features/auth/auth.service";
import { RouteGuardService } from "@/features/auth/route-guard.service";
import { NextInviteTokenCookieRepo } from "@/features/company/next/invite-token-cookie";
import { OnboardingIntentService } from "@/features/company/onboarding-intent.service";
import { EmailService, logMail } from "@/features/email/email.service";
import { LogMailTransport } from "@/features/email/log-mail.transport";
import type { MailTransport } from "@/features/email/mail-transport";
import { ResendMailTransport } from "@/features/email/resend-mail.transport";
import { EventService } from "@/features/event/event.service";
import { UserService } from "@/features/user/user.service";
import { ActiveWorkspaceService } from "@/features/workspace/active-workspace.service";
import { HandOverPublicEndpointsService } from "@/features/workspace/hand-over-public-endpoints.service";
import { WorkspaceDepartureService } from "@/features/workspace/workspace-departure.service";
import { WorkspaceSlugResolver } from "@/features/workspace/workspace-slug-resolver";
import { DomainEvent } from "@/features/event/domain-events";
import { QueryParamsPrecheckInteractor } from "@/core/base/query-params-precheck.interactor";
import { ValidateConnectedAccountIdsInteractor } from "@/core/validation/validators/validate-connected-account-ids.interactor";
import { ValidateThreadIdsInteractor } from "@/core/validation/validators/validate-thread-ids.interactor";
import { ValidateUserIdsInteractor } from "@/core/validation/validators/validate-user-ids.interactor";
import { ValidateWebhookDeliveryIdsInteractor } from "@/core/validation/validators/validate-webhook-delivery-ids.interactor";
import { ValidateWebhookIdsInteractor } from "@/core/validation/validators/validate-webhook-ids.interactor";
import { ValidateWidgetIdsInteractor } from "@/core/validation/validators/validate-widget-ids.interactor";
import { ExportRecordsInteractor } from "@/features/data-transfer/export/export-records.interactor";
import { ExportRecordWorkbookInteractor } from "@/features/data-transfer/export/export-record-workbook.interactor";
import { requestRecordWorkbookLabels } from "@/features/data-transfer/export/record-workbook-labels";
import { ImportRecordsInteractor } from "@/features/data-transfer/import/import-records.interactor";
import { ImportSpreadsheetInteractor } from "@/features/data-transfer/spreadsheet/import-spreadsheet.interactor";
import { CompleteOnboardingWizardInteractor } from "@/features/onboarding-wizard/complete-onboarding-wizard.interactor";
import { GetOnboardingWizardProgressInteractor } from "@/features/onboarding-wizard/get-onboarding-wizard-progress.interactor";
import { SaveOnboardingWizardProgressInteractor } from "@/features/onboarding-wizard/save-onboarding-wizard-progress.interactor";
import { CompleteOnboardingSetupStepInteractor } from "@/features/onboarding-wizard/complete-onboarding-setup-step.interactor";
import { GetUserByIdInteractor } from "@/features/user/get/get-user-by-id.interactor";
import { GetUserDetailsInteractor } from "@/features/user/get/get-user-details.interactor";
import { GetUsersInteractor } from "@/features/user/get/get-users.interactor";
import { ResolveUserOptionsInteractor } from "@/features/user/get/resolve-user-options.interactor";
import { RegisterOnboardingProfileInteractor } from "@/features/user/register/register-onboarding-profile.interactor";
import { WorkspaceRegistrationService } from "@/features/user/register/workspace-registration.service";
import { RegisterUserInteractor } from "@/features/user/register/register-user.interactor";
import { AdminUpdateUserDetailsInteractor } from "@/features/user/upsert/admin-update-user-details.interactor";
import { UpdateUserDetailsInteractor } from "@/features/user/upsert/update-user-details.interactor";
import { CreateWorkspaceInteractor } from "@/features/workspace/create-workspace.interactor";
import { GetMemberRemovalInteractor } from "@/features/workspace/get-member-removal.interactor";
import { JoinWorkspaceInteractor } from "@/features/workspace/join-workspace.interactor";
import { LeaveInactiveWorkspaceInteractor } from "@/features/workspace/leave-inactive-workspace.interactor";
import { LeaveWorkspaceInteractor } from "@/features/workspace/leave-workspace.interactor";
import { DeleteWorkspaceInteractor } from "@/features/workspace/delete-workspace.interactor";
import { UnrecordedSubscriptionCheck } from "@/ee/subscription/unrecorded-subscription-check";
import { GetWorkspaceDeletionInteractor } from "@/features/workspace/get-workspace-deletion.interactor";
import { GetTrialEligibilityInteractor } from "@/features/workspace/get-trial-eligibility.interactor";
import { GetWorkspaceLeaveInteractor } from "@/features/workspace/get-workspace-leave.interactor";
import { ListMyWorkspacesInteractor } from "@/features/workspace/list-my-workspaces.interactor";
import { ListWorkspaceLeavesInteractor } from "@/features/workspace/list-workspace-leaves.interactor";
import { RemoveWorkspaceMemberInteractor } from "@/features/workspace/remove-workspace-member.interactor";
import { RenameWorkspaceInteractor } from "@/features/workspace/rename-workspace.interactor";
import { UpdateWorkspaceSlugInteractor } from "@/features/workspace/update-workspace-slug.interactor";
import { WithdrawWorkspaceRequestInteractor } from "@/features/workspace/withdraw-workspace-request.interactor";
import { ContinueWithSocialsInteractor } from "@/features/auth/continue-with-socials.interactor";
import { DecideMcpConsentInteractor } from "@/features/auth/decide-mcp-consent.interactor";
import { ListMcpConsentWorkspacesInteractor } from "@/features/auth/list-mcp-consent-workspaces.interactor";
import { RequestMagicLinkInteractor } from "@/features/auth/request-magic-link.interactor";
import { McpWorkspaceAccessService } from "@/features/auth/mcp-workspace-access.service";
import { WorkspacePlanFactsService } from "@/ee/subscription/workspace-plan-facts.service";
import { ListAccountWorkspacesInteractor } from "@/features/workspace/list-account-workspaces.interactor";
import { RequestPasswordResetInteractor } from "@/features/auth/request-password-reset.interactor";
import { RequestOwnPasswordResetInteractor } from "@/features/auth/request-own-password-reset.interactor";
import { ResendVerificationEmailInteractor } from "@/features/auth/resend-verification-email.interactor";
import { VerifyEmailCodeInteractor } from "@/features/auth/verify-email-code.interactor";
import { ResetPasswordInteractor } from "@/features/auth/reset-password.interactor";
import { SignInWithEmailInteractor } from "@/features/auth/sign-in-with-email.interactor";
import { SignOutInteractor } from "@/features/auth/sign-out.interactor";
import { SignUpWithEmailInteractor } from "@/features/auth/sign-up-with-email.interactor";
import { env } from "@/env";
import { ChooseWorkspaceOnboardingInteractor } from "@/features/company/choose-workspace-onboarding.interactor";
import { GetCompanyInteractor } from "@/features/company/get-company.interactor";
import { GetOrCreateInviteTokenInteractor } from "@/features/company/get-or-create-invite-token.interactor";
import { GetInvitationLinkInteractor } from "@/features/company/get-invitation-link.interactor";
import { InviteTokenValidationInteractor } from "@/features/company/invite-token-validation.interactor";
import { InviteUsersByEmailInteractor } from "@/features/company/invite-users-by-email.interactor";
import { OpenInvitationInteractor } from "@/features/company/open-invitation.interactor";
import { DeleteRoleInteractor } from "@/features/role/delete-role.interactor";
import { GetRoleEditorInteractor } from "@/features/role/get-role-editor.interactor";
import { GetRolesInteractor } from "@/features/role/get-roles.interactor";
import { RoleManagementService } from "@/features/role/role-management.service";
import { UpsertRoleInteractor } from "@/features/role/upsert-role.interactor";
import { DeleteWidgetInteractor } from "@/features/widget/delete-widget.interactor";
import { GetCompanyWidgetsInteractor } from "@/features/widget/get-company-widgets.interactor";
import { GetWidgetByIdInteractor } from "@/features/widget/get-widget-by-id.interactor";
import { GetWidgetsInteractor } from "@/features/widget/get-widgets.interactor";
import { GetWidgetSummariesInteractor } from "@/features/widget/get-widget-summaries.interactor";
import { UpdateWidgetLayoutsInteractor } from "@/features/widget/update-widget-layouts.interactor";
import { CountChannelsNeedingActionInteractor } from "@/ee/messaging/connect/count-channels-needing-action.interactor";
import { CreateAuthLinkInteractor } from "@/ee/messaging/connect/create-auth-link.interactor";
import { DeleteAccountForBillingService } from "@/ee/messaging/connect/delete-account-for-billing.service";
import { DeleteAccountsForPlanInteractor } from "@/ee/messaging/connect/delete-accounts-for-plan.interactor";
import { DeleteConnectedAccountInteractor } from "@/ee/messaging/connect/delete-connected-account.interactor";
import { GetMyConnectedAccountsApiInteractor } from "@/ee/messaging/connect/get-my-connected-accounts-api.interactor";
import { GetMyConnectedAccountsContextInteractor } from "@/ee/messaging/connect/get-my-connected-accounts-context.interactor";
import { GetMessagingAccountsStateInteractor } from "@/ee/messaging/connect/get-messaging-accounts-state.interactor";
import { GetMyConnectedAccountsInteractor } from "@/ee/messaging/connect/get-my-connected-accounts.interactor";
import { RefreshConnectedAccountStatusesInteractor } from "@/ee/messaging/connect/refresh-connected-account-statuses.interactor";
import { ReconnectConnectedAccountInteractor } from "@/ee/messaging/connect/reconnect-connected-account.interactor";
import { ResyncConnectedAccountInteractor } from "@/ee/messaging/connect/resync-connected-account.interactor";
import { SetConnectedAccountSignatureInteractor } from "@/ee/messaging/connect/set-connected-account-signature.interactor";
import { SetConnectedAccountVisibilityInteractor } from "@/ee/messaging/connect/set-connected-account-visibility.interactor";
import { SetSelectedFoldersInteractor } from "@/ee/messaging/connect/set-selected-folders.interactor";
import { GetMessageAttachmentInteractor } from "@/ee/messaging/inbox/get-message-attachment.interactor";
import { GetMessagingFilterOptionsInteractor } from "@/ee/messaging/inbox/get-messaging-filter-options.interactor";
import { GetMessagingThreadInteractor } from "@/ee/messaging/inbox/get-messaging-thread.interactor";
import { GetMessagingThreadsInteractor } from "@/ee/messaging/inbox/get-messaging-threads.interactor";
import { GetUnreadThreadCountInteractor } from "@/ee/messaging/inbox/get-unread-thread-count.interactor";
import { MoveEmailThreadInteractor } from "@/ee/messaging/inbox/move-email-thread.interactor";
import { RefreshInboxInteractor } from "@/ee/messaging/inbox/refresh-inbox.interactor";
import { ResyncThreadInteractor } from "@/ee/messaging/inbox/resync-thread.interactor";
import { BackfillCalendarsInteractor } from "@/ee/messaging/ingest/backfill/backfill-calendars.interactor";
import { BackfillChatsInteractor } from "@/ee/messaging/ingest/backfill/backfill-chats.interactor";
import { BackfillEmailsInteractor } from "@/ee/messaging/ingest/backfill/backfill-emails.interactor";
import { PrepareBackfillInteractor } from "@/ee/messaging/ingest/backfill/prepare-backfill.interactor";
import { SweepEmailPresenceInteractor } from "@/ee/messaging/ingest/backfill/sweep-email-presence.interactor";
import { DispatchEmailPresenceSweepsInteractor } from "@/ee/messaging/ingest/dispatch-email-presence-sweeps.interactor";
import { ClaimBackfillInteractor } from "@/ee/messaging/ingest/claim-backfill.interactor";
import { ReleaseBackfillClaimInteractor } from "@/ee/messaging/ingest/release-backfill-claim.interactor";
import { ReprocessStuckWebhookEventsInteractor } from "@/ee/messaging/ingest/reprocess-stuck-webhook-events.interactor";
import { PruneInboundEventsInteractor } from "@/ee/messaging/webhooks/prune-inbound-events.interactor";
import { DiscardDraftInteractor } from "@/ee/messaging/outbound/discard-draft.interactor";
import { ListReviewDraftsInteractor } from "@/ee/messaging/outbound/list-review-drafts.interactor";
import { DraftSendGate } from "@/ee/messaging/outbound/draft-send-gate";
import { PruneDraftSendsInteractor } from "@/ee/messaging/outbound/prune-draft-sends.interactor";
import { ResolveProviderProfileInteractor } from "@/ee/messaging/outbound/resolve-provider-profile.interactor";
import { SaveDraftInteractor } from "@/ee/messaging/outbound/save-draft.interactor";
import { SaveNewThreadDraftInteractor } from "@/ee/messaging/outbound/save-new-thread-draft.interactor";
import { SaveReplyDraftInteractor } from "@/ee/messaging/outbound/save-reply-draft.interactor";
import { SendChatMessageInteractor } from "@/ee/messaging/outbound/send-chat-message.interactor";
import { SendEmailInteractor } from "@/ee/messaging/outbound/send-email.interactor";
import { EmailFileAttachments } from "@/ee/messaging/outbound/email-file-attachments";
import { StartChatInteractor } from "@/ee/messaging/outbound/start-chat.interactor";
import { AcceptRelationRequestInteractor } from "@/ee/messaging/posts/accept-relation-request.interactor";
import { CancelRelationRequestInteractor } from "@/ee/messaging/posts/cancel-relation-request.interactor";
import { CreateRelationRequestInteractor } from "@/ee/messaging/posts/create-relation-request.interactor";
import { PublishSocialPostInteractor } from "@/ee/messaging/posts/publish-social-post.interactor";
import { CommentOnSocialPostInteractor } from "@/ee/messaging/posts/comment-on-social-post.interactor";
import { ListManagedCompanyPagesInteractor } from "@/ee/messaging/posts/list-managed-company-pages.interactor";
import { GetSocialPostInteractor } from "@/ee/messaging/posts/get-social-post.interactor";
import { GetSocialProfileInteractor } from "@/ee/messaging/posts/get-social-profile.interactor";
import { ListRelationRequestsInteractor } from "@/ee/messaging/posts/list-relation-requests.interactor";
import { ListSocialCommentReactionsInteractor } from "@/ee/messaging/posts/list-social-comment-reactions.interactor";
import { ListSocialPostCommentsInteractor } from "@/ee/messaging/posts/list-social-post-comments.interactor";
import { ListSocialPostReactionsInteractor } from "@/ee/messaging/posts/list-social-post-reactions.interactor";
import { ListSocialPostsInteractor } from "@/ee/messaging/posts/list-social-posts.interactor";
import { SocialAccountService } from "@/ee/messaging/posts/social-account.service";
import { LinkedinBrowseSalesListInteractor } from "@/ee/messaging/sales-navigator/linkedin-browse-sales-list.interactor";
import { LinkedinListSalesListsInteractor } from "@/ee/messaging/sales-navigator/linkedin-list-sales-lists.interactor";
import { LinkedinListSalesSearchParametersInteractor } from "@/ee/messaging/sales-navigator/linkedin-list-sales-search-parameters.interactor";
import { LinkedinSaveToSalesListInteractor } from "@/ee/messaging/sales-navigator/linkedin-save-to-sales-list.interactor";
import { LinkedinSearchSalesCompaniesInteractor } from "@/ee/messaging/sales-navigator/linkedin-search-sales-companies.interactor";
import { LinkedinSearchSalesNavigatorInteractor } from "@/ee/messaging/sales-navigator/linkedin-search-sales-navigator.interactor";
import { LinkedinSearchSalesPeopleInteractor } from "@/ee/messaging/sales-navigator/linkedin-search-sales-people.interactor";
import { SalesNavigatorAccountService } from "@/ee/messaging/sales-navigator/sales-navigator-account.service";
import { UpdateThreadInteractor } from "@/ee/messaging/thread-state/update-thread.interactor";
import { UpdateThreadStateInteractor } from "@/ee/messaging/thread-state/update-thread-state.interactor";
import { ProcessAccountAddWebhookInteractor } from "@/ee/messaging/webhooks/account/process-account-add-webhook.interactor";
import { ProcessAccountReadyWebhookInteractor } from "@/ee/messaging/webhooks/account/process-account-ready-webhook.interactor";
import { ProcessAccountReconnectWebhookInteractor } from "@/ee/messaging/webhooks/account/process-account-reconnect-webhook.interactor";
import { ProcessAccountRemoveWebhookInteractor } from "@/ee/messaging/webhooks/account/process-account-remove-webhook.interactor";
import { ProcessAccountStatusWebhookInteractor } from "@/ee/messaging/webhooks/account/process-account-status-webhook.interactor";
import { ProcessCalendarDeleteWebhookInteractor } from "@/ee/messaging/webhooks/calendar/process-calendar-delete-webhook.interactor";
import { ProcessCalendarEventDeleteWebhookInteractor } from "@/ee/messaging/webhooks/calendar/process-calendar-event-delete-webhook.interactor";
import { ProcessCalendarEventUpsertWebhookInteractor } from "@/ee/messaging/webhooks/calendar/process-calendar-event-upsert-webhook.interactor";
import { ProcessCalendarUpsertWebhookInteractor } from "@/ee/messaging/webhooks/calendar/process-calendar-upsert-webhook.interactor";
import { ProcessChatDeleteWebhookInteractor } from "@/ee/messaging/webhooks/chat/process-chat-delete-webhook.interactor";
import { ProcessChatUpdateWebhookInteractor } from "@/ee/messaging/webhooks/chat/process-chat-update-webhook.interactor";
import { ProcessEmailDeleteWebhookInteractor } from "@/ee/messaging/webhooks/email/process-email-delete-webhook.interactor";
import { ProcessEmailFolderWebhookInteractor } from "@/ee/messaging/webhooks/email/process-email-folder-webhook.interactor";
import { ProcessEmailNewWebhookInteractor } from "@/ee/messaging/webhooks/email/process-email-new-webhook.interactor";
import { ProcessMessageDeleteWebhookInteractor } from "@/ee/messaging/webhooks/message/process-message-delete-webhook.interactor";
import { ProcessMessageNewWebhookInteractor } from "@/ee/messaging/webhooks/message/process-message-new-webhook.interactor";
import { ProcessMessageReactionWebhookInteractor } from "@/ee/messaging/webhooks/message/process-message-reaction-webhook.interactor";
import type { UnipileWebhookHandlerMap } from "@/ee/messaging/webhooks/process-unipile-webhook.interactor";
import { ProcessUnipileWebhookInteractor } from "@/ee/messaging/webhooks/process-unipile-webhook.interactor";
import { ProcessRelationWebhookInteractor } from "@/ee/messaging/webhooks/relation/process-relation-webhook.interactor";
import { DeleteWebhookInteractor } from "@/features/webhook/delete-webhook.interactor";
import { GetWebhookByIdInteractor } from "@/features/webhook/get-webhook-by-id.interactor";
import { GetWebhookDeliveriesInteractor } from "@/features/webhook/get-webhook-deliveries.interactor";
import { GetWebhookDeliveriesByWebhookInteractor } from "@/features/webhook/get-webhook-deliveries-by-webhook.interactor";
import { GetWebhookEventOptionsInteractor } from "@/features/webhook/get-webhook-event-options.interactor";
import { GetWebhooksInteractor } from "@/features/webhook/get-webhooks.interactor";
import { ResendWebhookDeliveryInteractor } from "@/features/webhook/resend-webhook-delivery.interactor";
import { UpsertWebhookInteractor } from "@/features/webhook/upsert-webhook.interactor";
import { GetWikiPagesInteractor } from "@/features/wiki/get-wiki-pages.interactor";
import { GetWikiCatalogInteractor } from "@/features/wiki/get-wiki-catalog.interactor";
import { SearchWikiPagesInteractor, sharedWikiSearchOrders } from "@/features/wiki/search-wiki-pages.interactor";
import { GetWikiPageInteractor } from "@/features/wiki/get-wiki-page.interactor";
import { CreateWikiPagesInteractor } from "@/features/wiki/create-wiki-pages.interactor";
import { MoveWikiPageInteractor } from "@/features/wiki/move-wiki-page.interactor";
import { UpdateWikiPageInteractor } from "@/features/wiki/update-wiki-page.interactor";
import { DeleteWikiPageInteractor } from "@/features/wiki/delete-wiki-page.interactor";
import { ProposeWikiPageChangesInteractor } from "@/features/wiki/propose-wiki-page-changes.interactor";
import { GetWikiPageProposalsInteractor } from "@/features/wiki/get-wiki-page-proposals.interactor";
import { ApproveWikiPageProposalInteractor } from "@/features/wiki/approve-wiki-page-proposal.interactor";
import { RejectWikiPageProposalInteractor } from "@/features/wiki/reject-wiki-page-proposal.interactor";
import { GetWikiKnowledgeGapsInteractor } from "@/features/wiki/get-wiki-knowledge-gaps.interactor";
import { PruneWikiKnowledgeGapsInteractor } from "@/features/wiki/prune-wiki-knowledge-gaps.interactor";
import { SyncStaleWikiSectionsInteractor } from "@/features/wiki/sync-stale-wiki-sections.interactor";
import { GetWikiGraphInteractor } from "@/features/wiki/get-wiki-graph.interactor";
import { GetWikiPageLinksInteractor } from "@/features/wiki/get-wiki-page-links.interactor";
import { GetWikiLinkReportInteractor } from "@/features/wiki/get-wiki-link-report.interactor";
import { PinWikiGraphNodeInteractor } from "@/features/wiki/pin-wiki-graph-node.interactor";
import { StartWikiHomepageSetupInteractor } from "@/features/wiki/start-wiki-homepage-setup.interactor";
import { GetWikiHomepageSetupStateInteractor } from "@/features/wiki/get-wiki-homepage-setup-state.interactor";
import { FailWikiWebsiteCrawlInteractor } from "@/ee/wiki-crawl/fail-wiki-website-crawl.interactor";
import { ResolveRecordSearchInteractor } from "@/features/records/resolve-record-search.interactor";
import { SearchRecordsInteractor } from "@/features/records/search-records.interactor";
import { DeleteDataViewInteractor } from "@/features/data-view/delete-data-view.interactor";
import { SaveDataViewStateInteractor } from "@/features/data-view/save-data-view-state.interactor";
import { SelectDataViewInteractor } from "@/features/data-view/select-data-view.interactor";
import { ShareDataViewInteractor } from "@/features/data-view/share-data-view.interactor";
import { HideSharedDataViewInteractor } from "@/features/data-view/hide-shared-data-view.interactor";
import { GetDataViewShareOptionsInteractor } from "@/features/data-view/get-data-view-share-options.interactor";
import { UpsertDataViewInteractor } from "@/features/data-view/upsert-data-view.interactor";
import { GetP13nInteractor } from "@/features/p13n/get-p13n.interactor";
import { UpsertP13nInteractor } from "@/features/p13n/upsert-p13n.interactor";
import {
  CONTACT_INQUIRY_LIMITS,
  SendContactInquiryInteractor,
} from "@/features/contact/send-contact-inquiry.interactor";
import { SendFeedbackInteractor } from "@/features/feedback/send-feedback.interactor";
import { CreateApiKeyInteractor } from "@/features/api-key/create-api-key.interactor";
import { DeleteApiKeyInteractor } from "@/features/api-key/delete-api-key.interactor";
import { AuthorizeMcpConnectionInteractor } from "@/features/auth/authorize-mcp-connection.interactor";
import { GetApiKeysInteractor } from "@/features/api-key/get-api-keys.interactor";
import { DisconnectConnectedAppInteractor } from "@/features/connected-apps/disconnect-connected-app.interactor";
import { GetConnectedAppsInteractor } from "@/features/connected-apps/get-connected-apps.interactor";
import { PrismaConnectedAppRepo } from "@/features/connected-apps/prisma-connected-app.repository";
import { AbandonCheckoutInteractor } from "@/ee/subscription/abandon-checkout.interactor";
import { CreateCheckoutSessionInteractor } from "@/ee/subscription/create-checkout-session.interactor";
import { GetBillingPortalUrlInteractor } from "@/ee/subscription/get-billing-portal-url.interactor";
import { GetSubscriptionInteractor } from "@/ee/subscription/get-subscription.interactor";
import { ProcessLemonSqueezyWebhookInteractor } from "@/ee/subscription/process-lemon-squeezy-webhook.interactor";
import { RefreshSubscriptionInteractor } from "@/ee/subscription/refresh-subscription.interactor";
import { DeactivateUsersAfterSubscriptionGracePeriodInteractor } from "@/ee/lifecycle/deactivate-users-after-subscription-grace-period.interactor";
import { DeleteConnectedAccountsForExpiredTrialsInteractor } from "@/ee/lifecycle/delete-connected-accounts-for-expired-trials.interactor";
import { DeleteConnectedAccountsForInactiveOwnersInteractor } from "@/ee/lifecycle/delete-connected-accounts-for-inactive-owners.interactor";
import { DeleteOrphanedUnipileAccountsInteractor } from "@/ee/lifecycle/delete-orphaned-unipile-accounts.interactor";
import { ExpireAdAttributionInteractor } from "@/ee/lifecycle/expire-ad-attribution.interactor";
import { SendLegalDocumentNoticesInteractor } from "@/ee/lifecycle/send-legal-document-notices.interactor";
import { SendTrialExtensionOfferInteractor } from "@/ee/lifecycle/send-trial-extension-offer.interactor";
import { SendWelcomeAndDemoInteractor } from "@/ee/lifecycle/send-welcome-and-demo.interactor";
import { WelcomeEmailDispatcher } from "@/ee/lifecycle/welcome-email-dispatcher";
import { WelcomeEmailListener } from "@/ee/lifecycle/welcome-email.listener";
import { AcceptLegalDocumentsInteractor } from "@/features/legal/accept-legal-documents.interactor";
import { GetLegalStatusInteractor } from "@/features/legal/get-legal-status.interactor";
import { DeliverWebhookInteractor } from "@/features/webhook/deliver-webhook.interactor";
import { AgentUsageService } from "@/ee/agent-chat/agent-usage.service";
import { ArchiveAgentConversationInteractor } from "@/ee/agent-chat/archive-agent-conversation.interactor";
import { ReconcileRetrievalReservationsInteractor } from "@/ee/agent-chat/reconcile-retrieval-reservations.interactor";
import { CancelAgentTurnInteractor } from "@/ee/agent-chat/cancel-agent-turn.interactor";
import { CreateChatSupportTicketInteractor } from "@/ee/agent-chat/create-chat-support-ticket.interactor";
import { DeleteAgentConversationInteractor } from "@/ee/agent-chat/delete-agent-conversation.interactor";
import { GetAgentConfigInteractor } from "@/ee/agent-chat/get-agent-config.interactor";
import { GetAgentConversationInteractor } from "@/ee/agent-chat/get-agent-conversation.interactor";
import { GetAgentRunStreamInteractor } from "@/ee/agent-chat/get-agent-run-stream.interactor";
import { GetContactsStepInteractor } from "@/ee/agent-chat/get-contacts-step.interactor";
import { ListAgentConversationsInteractor } from "@/ee/agent-chat/list-agent-conversations.interactor";
import { PrismaAgentChatRepo } from "@/ee/agent-chat/prisma-agent-chat.repository";
import { RecordSuggestionSignals } from "@/ee/agent-chat/record-suggestion-signals";
import { RespondToApprovalInteractor } from "@/ee/agent-chat/respond-to-approval.interactor";
import { RespondToUiCommandInteractor } from "@/ee/agent-chat/respond-to-ui-command.interactor";
import { RestoreAgentConversationInteractor } from "@/ee/agent-chat/restore-agent-conversation.interactor";
import { SendAgentMessageInteractor } from "@/ee/agent-chat/send-agent-message.interactor";
import { AgentTemplateRules } from "@/ee/agent-chat/agent-template-rules";
import { CorrectOperatorSubscriptionSnapshotInteractor } from "@/ee/operator/correct-operator-subscription-snapshot.interactor";
import { CreateAgentCreditAdjustmentInteractor } from "@/ee/operator/create-agent-credit-adjustment.interactor";
import { DeleteOperatorWorkspaceInteractor } from "@/ee/operator/delete-operator-workspace.interactor";
import { GetAdConversionExportInteractor } from "@/ee/operator/get/get-ad-conversion-export.interactor";
import { GetHostedAiOperatorOverviewInteractor } from "@/ee/operator/get/get-hosted-ai-operator-overview.interactor";
import { GetOperatorAuditLogsInteractor } from "@/ee/operator/get/get-operator-audit-logs.interactor";
import { GetOperatorBillingUsageInteractor } from "@/ee/operator/get/get-operator-billing-usage.interactor";
import { GetOperatorConsoleVisibilityInteractor } from "@/ee/operator/get/get-operator-console-visibility.interactor";
import { GetOperatorRiskSummaryInteractor } from "@/ee/operator/get/get-operator-risk-summary.interactor";
import { GetOperatorUserDetailInteractor } from "@/ee/operator/get/get-operator-user-detail.interactor";
import { GetOperatorUserSummaryInteractor } from "@/ee/operator/get/get-operator-user-summary.interactor";
import { GetOperatorUsersInteractor } from "@/ee/operator/get/get-operator-users.interactor";
import { GetOperatorWorkspaceStatsInteractor } from "@/ee/operator/get/get-operator-workspace-stats.interactor";
import { GetOperatorWorkspaceTagsInteractor } from "@/ee/operator/get/get-operator-workspace-tags.interactor";
import { GetOperatorWorkspacesInteractor } from "@/ee/operator/get/get-operator-workspaces.interactor";
import { OperatorAccessService } from "@/ee/operator/operator-access.service";
import { PrismaAdConversionExportRepo } from "@/ee/operator/prisma-ad-conversion-export.repository";
import { PrismaAdConversionUploadRepo } from "@/ee/operator/prisma-ad-conversion-upload.repository";
import { UploadAdConversionsInteractor } from "@/ee/operator/upload-ad-conversions.interactor";
import { AdConversionUploader } from "@/ee/operator/ad-conversion-uploader";
import { UploadAdConversionsSystemInteractor } from "@/ee/lifecycle/upload-ad-conversions-system.interactor";
import { GoogleDataManagerTransport } from "@/ee/operator/data-manager/google-data-manager-transport";
import { PrismaOperatorAccessRepo } from "@/ee/operator/prisma-operator-access.repository";
import { PrismaOperatorAuditRepo } from "@/ee/operator/prisma-operator-audit.repository";
import { PrismaOperatorBillingUsageRepo } from "@/ee/operator/prisma-operator-billing-usage.repository";
import { PrismaOperatorRiskSummaryRepo } from "@/ee/operator/prisma-operator-risk-summary.repository";
import { PrismaOperatorUsersRepo } from "@/ee/operator/prisma-operator-users.repository";
import { PrismaOperatorWorkspacesRepo } from "@/ee/operator/prisma-operator-workspaces.repository";
import { PrismaOperatorRepo } from "@/ee/operator/prisma-operator.repository";
import { ResetOperatorUserCreditsInteractor } from "@/ee/operator/reset-operator-user-credits.interactor";
import { UpdateHostedAiEnterpriseAllowanceInteractor } from "@/ee/operator/update-hosted-ai-enterprise-allowance.interactor";
import { UpdateEnterpriseFileStorageInteractor } from "@/ee/operator/update-enterprise-file-storage.interactor";
import { UpdateOperatorSubscriptionTermsInteractor } from "@/ee/operator/update-operator-subscription-terms.interactor";
import { UpdateOperatorUserPlatformAccessInteractor } from "@/ee/operator/update-operator-user-platform-access.interactor";
import { UpdateOperatorUserStatusInteractor } from "@/ee/operator/update-operator-user-status.interactor";
import { UpdateOperatorWorkspaceTagsInteractor } from "@/ee/operator/update-operator-workspace-tags.interactor";
import { FeedbackCreator } from "@/features/feedback/feedback.creator";
import { CreateSupportTicketInteractor } from "@/features/support/create-support-ticket.interactor";
import { WikiEmbeddingService } from "@/ee/wiki-retrieval/wiki-embedding.service";
import { DocsSemanticIndexDispatcher } from "@/ee/wiki-retrieval/docs-semantic-index-dispatcher";
import { DocsSemanticIndexService } from "@/ee/wiki-retrieval/docs-semantic-index.service";
import { PrismaDocsSectionRepo } from "@/features/mcp-tools/prisma-docs-section.repository";
import { getTenantUser, tenantStorage } from "@/core/decorators/tenant-context";
import type { QueryEmbedding } from "@/core/retrieval/retrieval-pipeline";
import { PrismaWikiWebsiteCrawlRepo } from "@/ee/wiki-crawl/prisma-wiki-website-crawl.repository";
import { WikiWebsiteCrawlService } from "@/ee/wiki-crawl/wiki-website-crawl.service";
import { WikiWebsiteSynthesisService } from "@/ee/wiki-crawl/wiki-website-synthesis.service";
import { NO_WIKI_SYNTHESIS_BRIEF } from "@/ee/wiki-crawl/wiki-synthesis-brief";
import { WikiSemanticQueryEmbedder } from "@/ee/wiki-retrieval/wiki-query-embedder";
import { WikiSemanticIndexService } from "@/ee/wiki-retrieval/wiki-semantic-index.service";
import { WikiSummaryService } from "@/ee/wiki-retrieval/wiki-summary.service";
import { WikiSemanticIndexDispatcher } from "@/ee/wiki-retrieval/wiki-semantic-index-dispatcher";
import { WikiSemanticIndexListener } from "@/ee/wiki-retrieval/wiki-semantic-index-listener";
export const getProviderAvatarService = (companyId: string) => {
  const records = createPrismaRecordRepo(companyId, getBackgroundTaskService());
  return new ProviderAvatarService(
    records,
    companyId,
    getBackgroundTaskService(),
    getRecordCalculationService(records),
  );
};
export const getAdvanceProviderAvatarInteractor = () => new AdvanceProviderAvatarInteractor(getProviderAvatarService);
export const getResolveRecordIdentitiesInteractor = () =>
  new ResolveRecordIdentitiesInteractor(getRecordAccessPolicy(), getRecordIdentityReader());
export const getSearchChannelCandidatesInteractor = () =>
  new SearchChannelCandidatesInteractor(getMessagingRepo(), getEntitlementService());
export const getCheckRecordIdentityInteractor = () =>
  new CheckRecordIdentityInteractor(getRecordRepo(), getRecordAccessPolicy());
const getRecordRepoOwners = (): RecordRepoOwners => ({
  widgets: getWidgetRepo(),
  views: getDataViewRepo(),
  personalizations: getP13nRepo(),
  trash: getTrashRepo(),
  events: getEventLogRepo(),
  webhooks: getWebhookRepo(),
  routines: getRoutineRepo(),
  rules: getAutomationRuleRepo(),
  members: getUserRepo(),
  roles: getRoleRepo(),
  subscriptions: getRecordEventSubscriptionRepo(),
  files: getRecordFileRepo(),
  deletedSources: getDeletedRecordSourceRepo(),
});
export const createPrismaRecordRepo = (companyId?: string, background?: Pick<BackgroundTaskService, "dispatch">) =>
  new PrismaRecordRepo(getRecordRepoOwners, companyId, background);
export const getRecordRepo = () => createPrismaRecordRepo(undefined, getBackgroundTaskService());
export const getRecordActivitiesRepo = () =>
  new PrismaRecordActivitiesRepo(getPermissionService(), messagingActivityIndex);
export const getMessagingActivitiesRepo = () => new PrismaMessagingActivitiesRepo();
export const getMessagingActivitySource = () =>
  new MessagingActivitySourceService(getMessagingActivitiesRepo(), getRecordIdentityReader(), getEntitlementService());
export const getRecordHistoryReader = () => new RecordHistoryReader(getRecordRepo());
export const getGetRecordActivityPresentationInteractor = () =>
  new GetRecordActivityPresentationInteractor(
    getDataViewStateRepo(),
    getRecordViewPolicy(),
    getGetRecordActivitiesInteractor(),
  );

export const getGetRecordActivitiesInteractor = () =>
  new GetRecordActivitiesInteractor(
    getRecordActivitiesRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordHistoryReader(),
    getMessagingActivitySource(),
    getTrashedRecordAccess(),
  );
export const getTrashedRecordAccess = () =>
  new TrashedRecordAccess(getRecordRepo(), getTrashRepo(), getTrashKindHandlers());
export const getGetTrashedRecordActivitiesInteractor = () =>
  new GetTrashedRecordActivitiesInteractor(getGetRecordActivitiesInteractor());
export const getGetIdentityRecordChoicesInteractor = () =>
  new GetIdentityRecordChoicesInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getRecordIdentityReader = () => new RecordIdentityReader(getRecordRepo(), getRecordAccessPolicy());
export const getResolveCommandInteractor = () =>
  new ResolveCommandInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getDataViewRepo(),
    getAgentUsageService(),
    getEntitlementService(),
  );

export const getGetCommandCatalogInteractor = () =>
  new GetCommandCatalogInteractor(getRecordRepo(), getRecordAccessPolicy(), getDataViewRepo());

export const getGetRecordNavigationInteractor = () =>
  new GetRecordNavigationInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getDiscoverRecordTypesInteractor = () =>
  new DiscoverRecordTypesInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getConfigureRecordsProviderInteractor = () =>
  new ConfigureRecordsProviderInteractor(
    getPreviewRecordConfigurationInteractor(),
    getApplyRecordConfigurationInteractor(),
  );
export const getQueryRecordMeasureInteractor = () =>
  new QueryRecordMeasureInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getRecordAccessPolicy = () => new RecordAccessPolicy(getUserRepo(), getRecordRepo());
export const getPreviewRecordDeletionInteractor = () =>
  new PreviewRecordDeletionInteractor(getRecordRepo(), getRecordAccessPolicy(), getRecordWriteService());
export const getRecordCalculationService = (records: RecordRepo = getRecordRepo()) =>
  new RecordCalculationService(records);
export const getRecordTrashService = (records: RecordRepo = getRecordRepo()) =>
  new RecordTrashService(records, getRecordCalculationService(records), getPlanLimitsService());
export const getPreviewCalculationInteractor = () =>
  new PreviewCalculationInteractor(getRecordRepo(), getRecordAccessPolicy(), getRecordCalculationService());
export const getRecordWriteService = (records: RecordRepo = getRecordRepo()) =>
  new RecordWriteService(
    records,
    getRecordAccessPolicy(),
    getRecordCalculationService(records),
    getAddressCandidateVerifier(),
    getRecordFileAttachmentService(),
    getAddressCheckService(),
    getPlanLimitsService(),
  );
const getAddressCandidateVerifier = () => new SignedAddressCandidateVerifier(env.BETTER_AUTH_SECRET);
const getDeletedRecordSourceRepo = () => new PrismaDeletedRecordSourceRepo();
const getRecordFileRepo = (companyId?: string) => new PrismaRecordFileRepo(companyId);
const getRecordFileAttachmentService = () =>
  new RecordFileAttachmentService(
    getRecordFileRepo(),
    { drivers: getFileStorageDriver, maxBytes: env.FILE_MAX_UPLOAD_BYTES },
    getBackgroundTaskService(),
  );
const getFileContentRepo = (companyId?: string) => new PrismaFileContentRepo(companyId);
const getDatabaseFileStorageDriver = (companyId?: string) =>
  new DatabaseFileStorageDriver(getFileContentRepo(companyId), env.BASE_URL);
const getFileStorageDriver = (name: string = env.FILE_STORAGE_DRIVER, companyId?: string): FileStorageDriver => {
  if (name === "database") return getDatabaseFileStorageDriver(companyId);
  if (name === "s3") return new S3FileStorageDriver(s3FileStorageConfig(env));
  if (name === "vercel-blob") return new VercelBlobFileStorageDriver(vercelBlobClient);
  throw new Error(`The ${name} file storage driver is unknown`);
};
const getRecordFileLinks = () => new RecordFileLinks(env.BETTER_AUTH_SECRET, env.BASE_URL);
const getRecordFileQuotaService = () =>
  new RecordFileQuotaService(
    {
      subscription: () => getCompanyRepo().findFileStoragePlan(),
      activeUsers: () => getUserRepo().countActiveUsers(),
      usedBytes: () => getRecordFileRepo().storageUsageCompanyWide(),
    },
    env.APP_MODE,
  );
const getRecordFileUploadService = () =>
  new RecordFileUploadService(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordFileRepo(),
    getRecordFileQuotaService(),
    {
      maxBytes: env.FILE_MAX_UPLOAD_BYTES,
      driver: env.FILE_STORAGE_DRIVER,
    },
  );
const getRecordFileAccessService = () =>
  new RecordFileAccessService(getRecordRepo(), getRecordAccessPolicy(), getRecordFileRepo());
const getRecordFileGrantTenant = () => new RecordFileGrantTenant(getRecordFileLinks(), getUserService());
export const getCreateRecordFileUploadInteractor = () =>
  new CreateRecordFileUploadInteractor(getRecordFileUploadService(), getFileStorageDriver, getRecordFileLinks());
export const getUploadRecordFileContentInteractor = () =>
  new UploadRecordFileContentInteractor(getRecordFileRepo(), getFileStorageDriver);
export const getUploadRecordFileContentByGrantInteractor = () =>
  new UploadRecordFileContentByGrantInteractor(getRecordFileGrantTenant(), getUploadRecordFileContentInteractor());
export const getGetRecordFileInteractor = () =>
  new GetRecordFileInteractor(getRecordFileAccessService(), getRecordFileLinks());
export const getDownloadRecordFileInteractor = () =>
  new DownloadRecordFileInteractor(
    getRecordFileAccessService(),
    getFileStorageDriver,
    frameAncestorsPolicy(env.APP_MODE),
  );
export const getPreviewRecordFileInteractor = () =>
  new PreviewRecordFileInteractor(getRecordFileAccessService(), getFileStorageDriver);
export const getDownloadRecordFileByGrantInteractor = () =>
  new DownloadRecordFileByGrantInteractor(getRecordFileGrantTenant(), getDownloadRecordFileInteractor());
export const getUploadRecordFileInteractor = () =>
  new UploadRecordFileInteractor(
    getRecordFileUploadService(),
    getRecordFileRepo(),
    getFileStorageDriver,
    getRecordRepo(),
    getMutateRecordInteractor(),
  );
export const getAttachRecordFileInteractor = () =>
  new AttachRecordFileInteractor(getRecordFileRepo(), getRecordFileAccessService(), {
    records: getRecordRepo(),
    mutate: getMutateRecordInteractor(),
  });
export const getRenameRecordFileInteractor = () =>
  new RenameRecordFileInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordWriteService(),
    getRecordFileRepo(),
  );
const getAgentChatFileService = () =>
  new AgentChatFileService(getRecordFileAccessService(), getRecordFileRepo(), getBackgroundTaskService());
export const getAgentNativeFileLoader = () =>
  new AgentNativeFileLoader(getRecordFileAccessService(), getFileStorageDriver);
export const getCreateAgentChatFileUploadInteractor = () =>
  new CreateAgentChatFileUploadInteractor(
    getEntitlementService(),
    getRecordFileUploadService(),
    getFileStorageDriver,
    getRecordFileLinks(),
  );
export const getCompleteAgentChatFileUploadInteractor = () =>
  new CompleteAgentChatFileUploadInteractor(
    getEntitlementService(),
    getRecordFileRepo(),
    getFileStorageDriver,
    getRecordFileIndexService,
    env.FILE_MAX_UPLOAD_BYTES,
  );
export const getReadRecordFileInteractor = () =>
  new ReadRecordFileInteractor(getGetRecordFileInteractor(), getRecordFileSearchRepo(), recordFileChunkWireLength);
export const getGetFileStorageUsageInteractor = () => new GetFileStorageUsageInteractor(getRecordFileQuotaService());
export const getPurgeExpiredRecordFilesInteractor = () =>
  new PurgeExpiredRecordFilesInteractor(getRecordFileRepo(), getBackgroundTaskService());
export const getPurgeCompanyRecordFilesInteractor = () =>
  new PurgeCompanyRecordFilesInteractor(
    (companyId) => getRecordFileRepo(companyId),
    (companyId) => (name) => getFileStorageDriver(name, companyId),
  );
export const getNormalizePhoneIdentitiesInteractor = () =>
  new NormalizePhoneIdentitiesInteractor(
    getRecordRepo(),
    (companyId) => createPrismaRecordRepo(companyId),
    getBackgroundTaskService(),
  );
export const getNormalizeCompanyPhoneIdentitiesInteractor = () =>
  new NormalizeCompanyPhoneIdentitiesInteractor((companyId) => createPrismaRecordRepo(companyId));
export const getPurgeCompanyFileObjectsInteractor = () =>
  new PurgeCompanyFileObjectsInteractor(() =>
    env.FILE_STORAGE_DRIVER === "database" ? [] : [getFileStorageDriver(env.FILE_STORAGE_DRIVER)],
  );
export const getRecordConfigurationService = (records: RecordRepo = getRecordRepo(), companyId?: string) =>
  new RecordConfigurationService(records, getRecordConfirmationRepo(companyId));
export const getRecordConfigurationWriter = (records: RecordRepo = getRecordRepo(), companyId?: string) =>
  new RecordConfigurationWriter(records, getRecordCalculationService(records), getWebhookPauseNotifier(companyId));
export const getGetRecordModelInteractor = () => new GetRecordModelInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getQueryRecordsInteractor = () => new QueryRecordsInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getExportRecordsInteractor = () =>
  new ExportRecordsInteractor(getRecordRepo(), getRecordAccessPolicy(), getEventService());
export const getExportRecordWorkbookInteractor = () =>
  new ExportRecordWorkbookInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getEventService(),
    requestRecordWorkbookLabels,
  );
export const getImportRecordsInteractor = () =>
  new ImportRecordsInteractor(getRecordRepo(), getRecordAccessPolicy(), getRecordWriteService());
export const getImportSpreadsheetInteractor = () =>
  new ImportSpreadsheetInteractor(getRecordRepo(), getQueryRecordsInteractor(), getImportRecordsInteractor());
export const getGetRecordInteractor = () => new GetRecordInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getGetRecordHeadingInteractor = () =>
  new GetRecordHeadingInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getEmbeddedSublistReader = () => new EmbeddedSublistReader(getQueryRecordsInteractor(), getP13nRepo());
export const getGetRecordEditorInteractor = () =>
  new GetRecordEditorInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordDetailLayoutReader(),
    getEmbeddedSublistReader(),
  );
export const getRecordDetailLayoutReader = () => new RecordDetailLayoutReader(getP13nRepo());
export const getReadRecordDetailLayoutInteractor = () =>
  new ReadRecordDetailLayoutInteractor(getRecordRepo(), getRecordAccessPolicy(), getRecordDetailLayoutReader());
export const getSaveRecordDetailLayoutInteractor = () =>
  new SaveRecordDetailLayoutInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getP13nRepo(),
    getRecordDetailLayoutReader(),
  );
export const getGetRecordChoicesInteractor = () =>
  new GetRecordChoicesInteractor(getRecordRepo(), getRecordAccessPolicy(), getQueryRecordsInteractor());
export const getMutateRecordInteractor = (confirmations?: RecordConfirmationService) =>
  new MutateRecordInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordWriteService(),
    getBackgroundTaskService(),
    getRecordTrashService(),
    (companyId, identities) =>
      synchronizeKnownAvatars(getProviderAvatarService, getMessagingRepo(), companyId, identities),
    confirmations,
  );
export const getMutateRecordInAppInteractor = () =>
  getMutateRecordInteractor(
    new RecordConfirmationService(getRecordConfirmationRepo(), getRecordRepo(), getPasskeyRepo(), getAuthService()),
  );
export const getPreviewRecordConfigurationInteractor = () =>
  new PreviewRecordConfigurationInteractor(getRecordRepo(), getRecordAccessPolicy(), getRecordConfigurationService());
export const getApplyRecordConfigurationInteractor = () =>
  new ApplyRecordConfigurationInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordConfigurationService(),
    getRecordConfigurationWriter(),
    getBackgroundTaskService(),
  );
export const getTrashRepo = (companyId?: string) => new PrismaTrashRepo(companyId);
const getConfigurationSystemPurge = (companyId?: string) => {
  const records = createPrismaRecordRepo(companyId, getBackgroundTaskService());
  return new ConfigurationSystemPurge(
    records,
    getRecordConfigurationService(records, companyId),
    getRecordConfigurationWriter(records, companyId),
    getTrashRepo(companyId),
    getBackgroundTaskService(),
  );
};
export const getTrashKindHandlers = (companyId?: string): TrashKindHandler[] => [
  new ConfigurationTrashHandler(
    createPrismaRecordRepo(companyId, getBackgroundTaskService()),
    getRecordAccessPolicy(),
    getPreviewRecordConfigurationInteractor(),
    getApplyRecordConfigurationInteractor(),
    getTrashRepo(companyId),
    getConfigurationSystemPurge(companyId),
  ),
  new RecordTrashHandler(
    createPrismaRecordRepo(companyId, getBackgroundTaskService()),
    getRecordAccessPolicy(),
    getBackgroundTaskService(),
    getRecordTrashService(createPrismaRecordRepo(companyId, getBackgroundTaskService())),
  ),
  ...entityTrashHandlers(companyId),
];
const entityTrashHandlers = (companyId?: string) => {
  const visibility = new EntityTrashVisibility();
  const events = getEventService();
  const trash = getTrashRepo(companyId);
  const widgets = new PrismaWidgetRepo(companyId);
  const wikiPages = getWikiPageRepo(companyId);
  const viewBlockers = new ViewTrashBlockers(
    createPrismaRecordRepo(companyId, getBackgroundTaskService()),
    createPrismaDataViewRepo(companyId),
    trash,
  );
  return [
    new EntityTrashHandler(
      {
        kind: "view",
        restoreOrder: 2,
        visibility: visibility.owned("view"),
        blockers: viewBlockers,
        restoreReferences: (ids) => viewBlockers.restoreReferences(ids),
        dependents: (ids) => trash.widgetItemIdsOnTrashedViews(ids),
      },
      createPrismaDataViewRepo(companyId),
      trash,
      events,
      companyId,
    ),
    new EntityTrashHandler(
      {
        kind: "widget",
        restoreOrder: 3,
        visibility: visibility.owned("widget"),
        blockers: new WidgetTrashBlockers(widgets, createPrismaRecordRepo(companyId, getBackgroundTaskService())),
      },
      widgets,
      trash,
      events,
      companyId,
    ),
    new EntityTrashHandler(
      {
        kind: "routine",
        restoreOrder: 2,
        visibility: visibility.administered("routine"),
        blockers: new RoutineTrashBlockers(getRoutineRepo(companyId), getCompanyRepo()),
        audit: {
          restored: DomainEvent.ROUTINE_RESTORED,
          deletedPermanently: DomainEvent.ROUTINE_DELETED_PERMANENTLY,
          label: "name",
        },
      },
      getRoutineRepo(companyId),
      trash,
      events,
      companyId,
    ),
    new EntityTrashHandler(
      {
        kind: "wikiPage",
        restoreOrder: 2,
        visibility: visibility.permitted("wikiPage", Resource.wiki),
        audit: {
          restored: DomainEvent.WIKI_PAGE_RESTORED,
          deletedPermanently: DomainEvent.WIKI_PAGE_DELETED_PERMANENTLY,
          label: "title",
        },
        blockers: new WikiPageTrashBlockers(wikiPages),
      },
      wikiPages,
      trash,
      events,
      companyId,
    ),
  ];
};
export const getPurgeExpiredTrashInteractor = () =>
  new PurgeExpiredTrashInteractor(getTrashRepo(), getBackgroundTaskService());
export const getBeginScheduledJobsInteractor = () =>
  new BeginScheduledJobsInteractor(getBackgroundTaskService(), getTrashRepo(), getAutomationRuleRepo());
export const getPurgeCompanyTrashInteractor = () => new PurgeCompanyTrashInteractor(getTrashRepo, getTrashKindHandlers);
export const getBillingUsageRepo = () => new PrismaBillingUsageRepo();
export const getReconcileBillingUsageInteractor = () =>
  new ReconcileBillingUsageInteractor(getBillingUsageRepo(), getBackgroundTaskService());
export const getReconcileWorkspaceBillingUsageInteractor = () =>
  new ReconcileWorkspaceBillingUsageInteractor(getBillingUsageRepo());
export const getQueryTrashInteractor = () =>
  new QueryTrashInteractor(getTrashRepo(), getRecordRepo(), getTrashKindHandlers(), getUserRepo());
export const getRestoreTrashInteractor = () => new RestoreTrashInteractor(getTrashRepo(), getTrashKindHandlers());
export const getPreviewTrashDeletionInteractor = () =>
  new PreviewTrashDeletionInteractor(getTrashRepo(), getTrashKindHandlers());
export const getDeleteTrashPermanentlyInteractor = () =>
  new DeleteTrashPermanentlyInteractor(getTrashRepo(), getTrashKindHandlers());
export const getEmptyTrashInteractor = () =>
  new EmptyTrashInteractor(getTrashRepo(), getRecordAccessPolicy(), getTrashKindHandlers());
export const getGetTrashedRecordInteractor = () =>
  new GetTrashedRecordInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getGetRecordEditorInteractor(),
    getTrashedRecordAccess(),
    getUserRepo(),
    getRecordTrashService(),
  );
export const getFailRecordOperationInteractor = () => new FailRecordOperationInteractor(getRecordRepo());
export const getSystemRecordOperationService = (companyId: string) => {
  const records = createPrismaRecordRepo(companyId, getBackgroundTaskService());
  return new RecordOperationService(
    records,
    getRecordAccessPolicy(),
    getRecordConfigurationService(records, companyId),
    getWebhookPauseNotifier(companyId),
    getRecordCalculationService(records),
    getRecordWriteService(records),
    getRecordConfigurationWriter(records, companyId),
    getRecordTrashService(records),
    companyId,
  );
};
export const getAdvanceSystemRecordOperationInteractor = () =>
  new AdvanceSystemRecordOperationInteractor(getSystemRecordOperationService);
export const getRecordOperationService = () =>
  new RecordOperationService(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordConfigurationService(),
    getWebhookPauseNotifier(),
    getRecordCalculationService(),
    getRecordWriteService(),
    getRecordConfigurationWriter(),
    getRecordTrashService(),
  );
export const getGetRecordOperationInteractor = () =>
  new GetRecordOperationInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getCancelRecordOperationInteractor = () =>
  new CancelRecordOperationInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getResumeRecordOperationInteractor = () =>
  new ResumeRecordOperationInteractor(getRecordRepo(), getRecordAccessPolicy(), getBackgroundTaskService());
export const getPermissionService = () => new PermissionService();
export const getUserRepo = () => new PrismaUserRepo(getPermissionService(), getBillingUsageRepo());
export const getCompanyRepo = () => new PrismaCompanyRepo(getBillingUsageRepo());
export const getWorkspaceSlugResolver = () => new WorkspaceSlugResolver(getCompanyRepo());
export const getRoleRepo = () => new PrismaRoleRepo(getBillingUsageRepo());
export const getP13nRepo = () => new PrismaP13nRepo();
export const createPrismaDataViewRepo = (companyId?: string) =>
  new PrismaDataViewRepo({ widgets: getWidgetRepo(), personalizations: getP13nRepo() }, companyId);
export const getDataViewRepo = () => createPrismaDataViewRepo();
export const getDataViewStateRepo = () => createPrismaDataViewRepo();
export const getWidgetDtoReaders = (): WidgetDtoReaders => ({
  chart: getRecordWidgetReader(),
  activityTimeline: getRecordActivityWidgetReader(),
  calendar: getRecordCalendarWidgetReader(),
  map: getRecordMapWidgetReader(),
});
export const getWidgetRepo = () => new PrismaWidgetRepo();
export const getWebhookRepo = () =>
  new PrismaWebhookRepo(getRecordEventSubscriptionRepo(), getPermissionService(), getWebhookDeliveryRepo());
export const getWebhookPauseNotifier = (companyId?: string) =>
  new WebhookPauseNotifier(
    companyId === undefined
      ? getWebhookRepo()
      : new PrismaWebhookRepo(
          getRecordEventSubscriptionRepo(companyId),
          getPermissionService(),
          getWebhookDeliveryRepo(),
          companyId,
        ),
    getEventService(),
    companyId,
  );

export const getRecordRecipientReader = () =>
  new RecordRecipientReader((companyId) => createPrismaRecordRepo(companyId), getRecordRecipientRepo());
export const getRecordRecipientRepo = () => new PrismaRecordRecipientRepo(getUserRepo());
export const getWebhookAdmissionRepo = () => new PrismaWebhookAdmissionRepo();
export const getWebhookOwnerGuard = () =>
  new WebhookOwnerGuard(getRecordRecipientReader(), getWebhookRepo(), (companyId) =>
    getWebhookPauseNotifier(companyId),
  );
export const getWebhookOwnerAccessListener = () =>
  new WebhookOwnerAccessListener(new WebhookOwnerReviewDispatcher(getBackgroundTaskService()));
export const getThreadRecordsRepo = () => new PrismaThreadRecordsRepo();
export const getWebhookTransport = () => new WebhookTransportService();
export const getRecordEventSubscriptionRepo = (companyId?: string) =>
  new PrismaRecordEventSubscriptionRepo(getRecordRepo(), getRecordAccessPolicy(), getUserRepo(), companyId);
export const getRoutineAdmission = () =>
  new RoutineAdmission(
    getRoutineRepo(),
    getBackgroundTaskService(),
    getRecordRecipientReader(),
    getAutomationRunTriggerSource(),
  );
export const getWebhookAdmission = () =>
  new WebhookAdmission(
    getRecordRecipientReader(),
    getBackgroundTaskService(),
    getWebhookAdmissionRepo(),
    getWebhookDeliveryRepo(),
    getPlanLimitsService(),
  );
export const getProcessEventInteractor = (
  admission: EventAdmission = new EventAdmissionGroup([
    getWebhookAdmission(),
    getRoutineAdmission(),
    getAutomationRuleAdmission(),
  ]),
) => new ProcessEventInteractor(getEventLogRepo(), admission);
export const getProcessDueEventsInteractor = () =>
  new ProcessDueEventsInteractor(getEventLogRepo(), getProcessEventInteractor(), getBackgroundTaskService());
export const getSweepRecordDeliveriesInteractor = () =>
  new SweepRecordDeliveriesInteractor(
    getEventLogRepo(),
    getWebhookDeliveryRepo(),
    getRecordRepo(),
    getBackgroundTaskService(),
  );
export const getRoutineRepo = (companyId?: string) =>
  new PrismaRoutineRepo(
    getRoutineEventAccessRepo(),
    getRecordEventSubscriptionRepo(companyId),
    getPermissionService(),
    () => getAgentChatRepo(),
    companyId,
  );

export const getRoutineEventAccessRepo = () => new PrismaRoutineEventAccessRepo(getRecordRecipientReader());
export const getWebhookDeliveryRepo = () => new PrismaWebhookDeliveryRepo(getRecordRecipientReader());
export const getEventLogRepo = () => new PrismaEventLogRepo(getBackgroundTaskService());
export const getWikiPageRepo = (companyId?: string) =>
  new PrismaWikiPageRepo(getPermissionService(), companyId, new PrismaWikiPageProposalRepo(companyId));
export const getWikiSectionRepo = () => new PrismaWikiSectionRepo(getWikiPageRepo());
export const getWikiKnowledgeGapRepo = () => new PrismaWikiKnowledgeGapRepo();
export const getWikiGraphRepo = () => new PrismaWikiGraphRepo(getWikiPageRepo());
export const getMessagingRepo = () =>
  new PrismaMessagingRepo(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordIdentityReader(),
    getConnectedAccountRepo(),
  );
export const getConnectedAccountRepo = () =>
  new PrismaConnectedAccountRepo(getPermissionService(), getUnipileWebhookRepo(), getBillingUsageRepo());
export const getUnipileWebhookRepo = () => new PrismaUnipileWebhookRepo();
export const getCalendarRepo = () => new PrismaCalendarRepo();
export const getCalendarEventsRepo = () => new PrismaCalendarEventsRepo();
export const getAgentChatRepo = (): PrismaAgentChatRepo =>
  new PrismaAgentChatRepo(getWikiPageRepo(), getPermissionService(), getRoutineRepo());
export const getOperatorRepo = () =>
  new PrismaOperatorRepo(getAgentChatRepo(), {
    users: getUserRepo(),
    companies: getCompanyRepo(),
    identities: getAuthService(),
    inboundEvents: getUnipileWebhookRepo(),
  });
export const getOperatorAccessRepo = () => new PrismaOperatorAccessRepo();

export const getMailTransport = (): MailTransport | null => {
  if (env.NODE_ENV !== "production") return new LogMailTransport(logMail);
  return env.RESEND_API_KEY ? new ResendMailTransport(env.RESEND_API_KEY) : null;
};
export const getEmailService = () => new EmailService(getMailTransport());
export const getAuthService = () => new AuthService(getEmailService());
export const getOperatorAccessService = () => new OperatorAccessService(getAuthService(), getOperatorAccessRepo());
export const getActiveWorkspaceService = () => new ActiveWorkspaceService(getAuthService(), getUserRepo());
export const getWorkspacePlanService = () => new WorkspacePlanService(getCompanyRepo());
export const getUserService = () =>
  new UserService(
    getAuthService(),
    getUserRepo(),
    getActiveWorkspaceService(),
    getWorkspacePlanService(),
    getIntegrationRequestLimiter(),
  );
export const getRouteGuardService = () =>
  new RouteGuardService(
    getAuthService(),
    getUserRepo(),
    getCompanyRepo(),
    getGetLegalStatusInteractor(),
    getActiveWorkspaceService(),
  );
export const getBackgroundTaskService = () => new BackgroundTaskService();
export const getInviteTokenCookieRepo = () => new NextInviteTokenCookieRepo();
export const getOnboardingIntentService = () =>
  new OnboardingIntentService(getInviteTokenValidationInteractor(), env.BETTER_AUTH_SECRET);
export const getCountPendingMembersInteractor = () => new CountPendingMembersInteractor(getUserRepo());
export const getWikiEmbeddingService = () => new WikiEmbeddingService(getAgentUsageService());
export const getWikiSummaryService = () => new WikiSummaryService(getAgentUsageService());
export const getWikiSemanticIndexService = () =>
  new WikiSemanticIndexService(getWikiSectionRepo(), getWikiEmbeddingService(), getWikiSummaryService());
const getWikiSemanticIndexDispatcher = (trigger: "write" | "search") =>
  new WikiSemanticIndexDispatcher(getWikiSectionRepo(), getWikiEmbeddingService(), getBackgroundTaskService(), trigger);
export const getWikiSemanticIndexListener = () =>
  new WikiSemanticIndexListener(getWikiSemanticIndexDispatcher("write"));
export const getDocsSectionRepo = () => new PrismaDocsSectionRepo();
export const getDocsSemanticIndexService = () =>
  new DocsSemanticIndexService(getDocsSectionRepo(), getAgentUsageService());
export const getDocsSemanticIndexDispatcher = () =>
  new DocsSemanticIndexDispatcher(getDocsSectionRepo(), getBackgroundTaskService());
export const getRetrievalQueryEmbedder = (): QueryEmbedding | null => {
  const tenant = tenantStorage.getStore();
  if (!tenant?.user || tenant.bypass) return null;
  const embedder = new WikiSemanticQueryEmbedder(getWikiEmbeddingService());
  return (query, wait) => embedder.embedQuery(query, wait);
};
export const getSearchCatalogRepo = () => new PrismaSearchCatalogRepo();
export const getSearchCatalogIndexService = () =>
  new SearchCatalogIndexService(
    getSearchCatalogRepo(),
    getRecordRepo(),
    getDataViewRepo(),
    getWikiEmbeddingService(),
    getAgentUsageService(),
  );
export const getSearchCommandCatalogInteractor = () =>
  new SearchCommandCatalogInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getDataViewRepo(),
    getSearchCatalogRepo(),
    getDocsSectionRepo(),
    getRetrievalQueryEmbedder(),
    new SearchCatalogIndexDispatcher(getBackgroundTaskService()),
  );
const getWikiSemanticRetrieval = () => ({
  embedder: new WikiSemanticQueryEmbedder(getWikiEmbeddingService()),
  scheduler: getWikiSemanticIndexDispatcher("search"),
  gaps: getWikiKnowledgeGapRepo(),
});

import { IndexRecordFilesInteractor } from "@/features/record-file-index/index-record-files.interactor";
import { PrismaRecordFileSearchRepo } from "@/features/record-file-index/prisma-record-file-search.repository";
import { ReadRecordFileContentInteractor } from "@/features/record-file-index/read-record-file-content.interactor";
import type { RecordFileStorageResolver } from "@/features/record-file-index/record-file-index.service";
import { RecordFileIndexService } from "@/features/record-file-index/record-file-index.service";
import { SearchRecordFilesInteractor } from "@/features/record-file-index/search-record-files.interactor";
import { SweepRecordFileIndexInteractor } from "@/features/record-file-index/sweep-record-file-index.interactor";
import { RecordFileSemanticIndexScheduler } from "@/ee/record-file-index/record-file-semantic-index-scheduler";
import { RecordFileSemanticIndexService } from "@/ee/record-file-index/record-file-semantic-index.service";
const getRecordFileSearchRepo = () => new PrismaRecordFileSearchRepo();
const getRecordFileIndexStorage =
  (companyId: string): RecordFileStorageResolver =>
  (driver) =>
    driver === "database" || driver === env.FILE_STORAGE_DRIVER ? getFileStorageDriver(driver, companyId) : null;
const getRecordFileIndexService = (companyId: string) =>
  new RecordFileIndexService(
    getRecordFileRepo(companyId),
    getRecordFileIndexStorage(companyId),
    new RecordFileSemanticIndexService(getRecordFileRepo(companyId), getWikiEmbeddingService(), companyId),
  );
export const getIndexRecordFilesInteractor = () => new IndexRecordFilesInteractor(getRecordFileIndexService);
export const getSweepRecordFileIndexInteractor = () =>
  new SweepRecordFileIndexInteractor(getRecordFileRepo(), getBackgroundTaskService());
const getRecordFileSemanticRetrieval = () => ({
  embedder: new WikiSemanticQueryEmbedder(getWikiEmbeddingService()),
  scheduler: new RecordFileSemanticIndexScheduler(
    getRecordFileRepo(),
    getWikiEmbeddingService(),
    getBackgroundTaskService(),
  ),
});
export const getSearchRecordFilesInteractor = () =>
  new SearchRecordFilesInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordFileSearchRepo(),
    getRecordFileSemanticRetrieval(),
  );
export const getReadRecordFileContentInteractor = () =>
  new ReadRecordFileContentInteractor(getRecordFileAccessService(), getRecordFileSearchRepo());

export const getSendWelcomeAndDemoInteractor = () => new SendWelcomeAndDemoInteractor(getUserRepo(), getEmailService());
export const getWelcomeEmailDispatcher = () => new WelcomeEmailDispatcher(getSendWelcomeAndDemoInteractor());
export const getWelcomeEmailListener = () => new WelcomeEmailListener(getWelcomeEmailDispatcher());

const EXPECTED_EVENT_LISTENERS = [
  {
    factory: getWikiSemanticIndexListener,
    events: [DomainEvent.WIKI_PAGE_CREATED, DomainEvent.WIKI_PAGE_UPDATED],
  },
  {
    factory: getWebhookOwnerAccessListener,
    events: [DomainEvent.USER_UPDATED, DomainEvent.ROLE_UPDATED, DomainEvent.ROLE_DELETED],
  },
  {
    factory: getWelcomeEmailListener,
    events: [DomainEvent.USER_REGISTERED, DomainEvent.USER_UPDATED],
  },
] as const;

export const getEventService = () => {
  const listeners = EXPECTED_EVENT_LISTENERS.map(({ factory, events }) => {
    const listener = factory();
    for (const event of events) {
      if (!listener.handles(event)) {
        throw new Error(
          `Event listener ${listener.constructor.name} is missing handler for "${event}". ` +
            `Check its declarative \`handlers\` field.`,
        );
      }
    }
    return listener;
  });

  return new EventService(listeners, getEventLogRepo());
};
export const getSubscriptionService = () => new SubscriptionService(getCompanyRepo());
export const getEntitlementService = () => new EntitlementService(getCompanyRepo());
export const getPlanLimitsService = () => new PlanLimitsService(new PrismaPlanUsageRepo(), env.APP_MODE);
export const getGetPlanUsageInteractor = () => new GetPlanUsageInteractor(getPlanLimitsService());
export const getGetPlanFitInteractor = () => new GetPlanFitInteractor(getPlanLimitsService());
export const getFreePlanPauseService = () =>
  new FreePlanPauseService(
    getUserRepo(),
    getCompanyRepo(),
    (companyId) => getRoutineRepo(companyId),
    (companyId) => getAutomationRuleRepo(companyId),
    getHandOverPublicEndpointsService(),
    env.APP_MODE,
    new PaidSeatQuantitySync(getCompanyRepo(), getSubscriptionService()).sync,
  );
export const getSyncFreePlanPausesInteractor = () =>
  new SyncFreePlanPausesInteractor(getUserRepo(), getFreePlanPauseService(), getEmailService());
export const getSwapFreePlanSeatInteractor = () =>
  new SwapFreePlanSeatInteractor(
    getUserRepo(),
    getEventService(),
    getFreePlanPauseService(),
    getHandOverPublicEndpointsService(),
  );
export const getGetPlanPauseStateInteractor = () => new GetPlanPauseStateInteractor(getUserRepo());
const getIntegrationRequestLimiter = () =>
  new IntegrationRequestLimiter(
    new ApiRateLimitService(
      new PrismaApiRateLimitRepo(),
      async (companyId) => (await getPlanLimitsService().plan(companyId)).limits,
    ),
  );
export const getMessagingService = () => new MessagingService();
export const getDraftSendGate = () => new DraftSendGate(getMessagingRepo());
export const getDeleteAccountForBillingService = () =>
  new DeleteAccountForBillingService(getConnectedAccountRepo(), getMessagingService(), getEventService());
export const getIngestUnipileWebhookInteractor = () =>
  new IngestUnipileWebhookInteractor(getUnipileWebhookRepo(), getProcessUnipileWebhookInteractor());

export const getUserIdsValidator = () => new ValidateUserIdsInteractor(getUserRepo());
export const getQueryParamsPrecheck = () =>
  new QueryParamsPrecheckInteractor(
    getUserIdsValidator(),
    getThreadIdsValidator(),
    getConnectedAccountIdsValidator(),
    getWebhookIdsValidator(),
  );
export const getWidgetIdsValidator = () => new ValidateWidgetIdsInteractor(getWidgetRepo());
export const getWebhookIdsValidator = () => new ValidateWebhookIdsInteractor(getWebhookRepo());
export const getWebhookDeliveryIdsValidator = () => new ValidateWebhookDeliveryIdsInteractor(getWebhookDeliveryRepo());
export const getThreadIdsValidator = () => new ValidateThreadIdsInteractor(getMessagingRepo());
export const getConnectedAccountIdsValidator = () =>
  new ValidateConnectedAccountIdsInteractor(getConnectedAccountRepo());

export const getRegisterUserInteractor = () =>
  new RegisterUserInteractor(
    getAuthService(),
    getUserRepo(),
    getEventService(),
    getRouteGuardService(),
    getCompanyRepo(),
    new WorkspaceRegistrationService(getCompanyRepo(), getRoleRepo(), getUserRepo()),
    getPlanLimitsService(),
    getOnboardingFunnelRepo(),
  );

export const getRegisterOnboardingProfileInteractor = () =>
  new RegisterOnboardingProfileInteractor(
    getAuthService(),
    getOnboardingIntentService(),
    getInviteTokenCookieRepo(),
    getRegisterUserInteractor(),
  );

export const getAdAttributionCookieStore = () => new NextAdAttributionCookieStore();

export const getReadAdAttributionConsentInteractor = () =>
  new ReadAdAttributionConsentInteractor(getAdAttributionCookieStore());

export const getDecideAdAttributionConsentInteractor = () =>
  new DecideAdAttributionConsentInteractor(getAdAttributionCookieStore());

export const getCaptureAdClickInteractor = () => new CaptureAdClickInteractor(getAdAttributionCookieStore());

export const getWithdrawAdAttributionInteractor = () =>
  new WithdrawAdAttributionInteractor(getRouteGuardService(), getUserRepo(), getAdAttributionCookieStore());

export const getUpdateUserDetailsInteractor = () =>
  new UpdateUserDetailsInteractor(getUserRepo(), getEventService(), getAuthService());

const getOwnListImport = () => new OwnListImport(getWorkspaceSetupRepo(), getRecordSuggestionSignals());

export const getCompleteOnboardingWizardInteractor = () =>
  new CompleteOnboardingWizardInteractor(getUserRepo(), getRouteGuardService(), getOwnListImport());
export const getGetOwnListImportInteractor = () => new GetOwnListImportInteractor(getOwnListImport());
export const getCompleteOnboardingSetupStepInteractor = () =>
  new CompleteOnboardingSetupStepInteractor(getUserRepo(), getRouteGuardService(), getOnboardingFunnelRepo());

export const getOnboardingFunnelRepo = () => new PrismaOnboardingFunnelRepo();
export const getGetOnboardingJobChoiceInteractor = () =>
  new GetOnboardingJobChoiceInteractor(getOnboardingFunnelRepo());
export const getSelectOnboardingJobInteractor = () =>
  new SelectOnboardingJobInteractor(getOnboardingFunnelRepo(), getUserRepo(), getRouteGuardService());
export const getRecordAgentConnectedInteractor = () => new RecordAgentConnectedInteractor(getOnboardingFunnelRepo());
export const getRecordAgentFirstCallInteractor = () => new RecordAgentFirstCallInteractor(getCompanyRepo());
export const getRecordChannelSkippedInteractor = () =>
  new RecordChannelSkippedInteractor(getOnboardingFunnelRepo(), getRouteGuardService());
export const getRecordDiscoveryAnswerInteractor = () =>
  new RecordDiscoveryAnswerInteractor(getCompanyRepo(), getRouteGuardService());

export const getGetOnboardingWizardProgressInteractor = () =>
  new GetOnboardingWizardProgressInteractor(getUserRepo(), getRouteGuardService());

export const getSaveOnboardingWizardProgressInteractor = () =>
  new SaveOnboardingWizardProgressInteractor(getUserRepo(), getRouteGuardService());

export const getGetUserDetailsInteractor = () => new GetUserDetailsInteractor();

export const getGetUserByIdInteractor = () => new GetUserByIdInteractor(getUserRepo());
export const getResolveUserOptionsInteractor = () => new ResolveUserOptionsInteractor(getUserRepo());

export const getAdminUpdateUserDetailsInteractor = () =>
  new AdminUpdateUserDetailsInteractor(
    getUserRepo(),
    getRoleRepo(),
    getEventService(),
    getSubscriptionService(),
    getCompanyRepo(),
    getUserRepo(),
    getReleaseOwnerRoutinesInteractor(),
    getRecordAccessPolicy(),
    getPlanLimitsService(),
  );

export const getGetUsersInteractor = () =>
  new GetUsersInteractor(getUserRepo(), getDataViewStateRepo(), "interactive", getQueryParamsPrecheck());

export const getGetUsersApiInteractor = () =>
  new GetUsersInteractor(getUserRepo(), getDataViewStateRepo(), "api", getQueryParamsPrecheck());

export const getListMyWorkspacesInteractor = () =>
  new ListMyWorkspacesInteractor(getAuthService(), getActiveWorkspaceService(), getUserRepo());

export const getGetTrialEligibilityInteractor = () =>
  new GetTrialEligibilityInteractor(getAuthService(), getUserRepo());

export const getWithdrawWorkspaceRequestInteractor = () =>
  new WithdrawWorkspaceRequestInteractor(getAuthService(), getUserRepo(), getWorkspaceDepartureService());

export const getCreateWorkspaceInteractor = () =>
  new CreateWorkspaceInteractor(
    getAuthService(),
    getRouteGuardService(),
    getUserRepo(),
    new WorkspaceRegistrationService(getCompanyRepo(), getRoleRepo(), getUserRepo()),
    getEventService(),
  );

export const getRenameWorkspaceInteractor = () => new RenameWorkspaceInteractor(getCompanyRepo());

export const getUpdateWorkspaceSlugInteractor = () => new UpdateWorkspaceSlugInteractor(getCompanyRepo());

export const getWorkspaceDepartureService = () =>
  new WorkspaceDepartureService(
    getAuthService(),
    getUserRepo(),
    getEventService(),
    getSubscriptionService(),
    getCompanyRepo(),
    getUserRepo(),
    getReleaseOwnerRoutinesInteractor(),
    getConnectedAccountRepo(),
    getDeleteAccountForBillingService(),
    getHandOverPublicEndpointsService(),
    getAgentRunnerRevocation(),
    getAutomationRuleRepo(),
  );

export const getLeaveWorkspaceInteractor = () =>
  new LeaveWorkspaceInteractor(getAuthService(), getUserRepo(), getRoleRepo(), getWorkspaceDepartureService());

export const getLeaveInactiveWorkspaceInteractor = () =>
  new LeaveInactiveWorkspaceInteractor(
    getAuthService(),
    getUserRepo(),
    getUserRepo(),
    getRoleRepo(),
    getWorkspaceDepartureService(),
  );

export const getGetWorkspaceLeaveInteractor = () => new GetWorkspaceLeaveInteractor(getUserRepo(), getRoleRepo());

export const getListWorkspaceLeavesInteractor = () =>
  new ListWorkspaceLeavesInteractor(getAuthService(), getUserRepo());

export const getDeleteWorkspaceInteractor = () =>
  new DeleteWorkspaceInteractor(
    getAuthService(),
    getCompanyRepo(),
    getUserRepo(),
    getConnectedAccountRepo(),
    getDeleteAccountForBillingService(),
    getUnipileWebhookRepo(),
    getUnrecordedSubscriptionCheck(),
    getBackgroundTaskService(),
  );

export const getUnrecordedSubscriptionCheck = () =>
  new UnrecordedSubscriptionCheck(getSubscriptionService(), getCompanyRepo(), getEmailService());

export const getGetWorkspaceDeletionInteractor = () =>
  new GetWorkspaceDeletionInteractor(getAuthService(), getCompanyRepo());

export const getRemoveWorkspaceMemberInteractor = () =>
  new RemoveWorkspaceMemberInteractor(
    getUserRepo(),
    getRoleRepo(),
    getUserRepo(),
    getWorkspaceDepartureService(),
    getCompanyRepo(),
    getEmailService(),
    getRecordAccessPolicy(),
  );

export const getGetMemberRemovalInteractor = () => new GetMemberRemovalInteractor(getUserRepo(), getRoleRepo());

export const getJoinWorkspaceInteractor = () =>
  new JoinWorkspaceInteractor(
    getAuthService(),
    getOnboardingIntentService(),
    getUserRepo(),
    getUserRepo(),
    getEventService(),
    getPlanLimitsService(),
  );

export const getSignInWithEmailInteractor = () => new SignInWithEmailInteractor(getAuthService());

export const getSignUpWithEmailInteractor = () =>
  new SignUpWithEmailInteractor(getAuthService(), getOnboardingIntentService(), getUserRepo());

export const getRequestMagicLinkInteractor = () => new RequestMagicLinkInteractor(getAuthService());

export const getRequestPasswordResetInteractor = () =>
  new RequestPasswordResetInteractor(getAuthService(), getOnboardingIntentService());

export const getRequestOwnPasswordResetInteractor = () => new RequestOwnPasswordResetInteractor(getAuthService());

export const getResetPasswordInteractor = () =>
  new ResetPasswordInteractor(getAuthService(), getOnboardingIntentService());

export const getContinueWithSocialsInteractor = () =>
  new ContinueWithSocialsInteractor(getAuthService(), getUserRepo());

export const getResendVerificationEmailInteractor = () => new ResendVerificationEmailInteractor(getAuthService());

export const getVerifyEmailCodeInteractor = () => new VerifyEmailCodeInteractor(getAuthService());

export const getSignOutInteractor = () =>
  new SignOutInteractor(getAuthService(), getOnboardingIntentService(), getInviteTokenCookieRepo());

export const getListMcpConsentWorkspacesInteractor = () =>
  new ListMcpConsentWorkspacesInteractor(
    getAuthService(),
    getListMyWorkspacesInteractor(),
    getRouteGuardService(),
    getUserRepo(),
  );

export const getDecideMcpConsentInteractor = () =>
  new DecideMcpConsentInteractor(
    getAuthService(),
    getRouteGuardService(),
    getListMcpConsentWorkspacesInteractor(),
    getUserRepo(),
  );

export const getMcpWorkspaceAccessService = () =>
  new McpWorkspaceAccessService(getUserRepo(), getRouteGuardService(), getWorkspaceSlugResolver());

export const getWorkspacePlanFactsService = () =>
  new WorkspacePlanFactsService(getCompanyRepo(), getPlanLimitsService(), env.APP_MODE, env.BASE_URL);

export const getListAccountWorkspacesInteractor = () =>
  new ListAccountWorkspacesInteractor(
    getAuthService(),
    getMcpWorkspaceAccessService(),
    getWorkspacePlanFactsService(),
    new PrismaPlanUsageRepo(),
  );

export const getGetCompanyInteractor = () => new GetCompanyInteractor(getCompanyRepo());

export const getGetOrCreateInviteTokenInteractor = () => new GetOrCreateInviteTokenInteractor(getCompanyRepo());
export const getGetInvitationLinkInteractor = () =>
  new GetInvitationLinkInteractor(getGetOrCreateInviteTokenInteractor());

export const getInviteUsersByEmailInteractor = () =>
  new InviteUsersByEmailInteractor(
    getEmailService(),
    getGetOrCreateInviteTokenInteractor(),
    getCompanyRepo(),
    getPlanLimitsService(),
    getOnboardingFunnelRepo(),
  );

export const getInviteTokenValidationInteractor = () => new InviteTokenValidationInteractor(getCompanyRepo());

export const getOpenInvitationInteractor = () =>
  new OpenInvitationInteractor(getInviteTokenValidationInteractor(), getAuthService(), getOnboardingIntentService());

export const getChooseWorkspaceOnboardingInteractor = () =>
  new ChooseWorkspaceOnboardingInteractor(
    getRouteGuardService(),
    getOnboardingIntentService(),
    getInviteTokenCookieRepo(),
  );

export const getRoleManagementService = () => {
  const records = getRecordRepo();
  return new RoleManagementService(
    getRoleRepo(),
    records,
    getRecordAccessPolicy(),
    getRecordConfigurationService(records),
    getRecordConfigurationWriter(records),
    getEventService(),
  );
};
export const getGetRoleEditorInteractor = () => new GetRoleEditorInteractor(getRoleManagementService());

export const getUpsertRoleInteractor = () => new UpsertRoleInteractor(getRoleManagementService());

export const getGetRolesInteractor = () =>
  new GetRolesInteractor(getRoleRepo(), getDataViewStateRepo(), "interactive", getQueryParamsPrecheck());
export const getGetRolesApiInteractor = () =>
  new GetRolesInteractor(getRoleRepo(), getDataViewStateRepo(), "api", getQueryParamsPrecheck());

export const getDeleteRoleInteractor = () => new DeleteRoleInteractor(getRoleManagementService());

export const getGetWidgetsInteractor = () =>
  new GetWidgetsInteractor(getWidgetRepo(), getDataViewStateRepo(), getWidgetDtoReader());
export const getGetWidgetSummariesInteractor = () =>
  new GetWidgetSummariesInteractor(getWidgetRepo(), getDataViewStateRepo());

export const getDeleteWidgetInteractor = () =>
  new DeleteWidgetInteractor(getWidgetRepo(), getWidgetIdsValidator(), getTrashRepo());

export const getUpdateWidgetLayoutsInteractor = () => new UpdateWidgetLayoutsInteractor(getWidgetRepo());

export const getGetCompanyWidgetsInteractor = () => new GetCompanyWidgetsInteractor(getWidgetRepo());

export const getGetWidgetByIdInteractor = () => new GetWidgetByIdInteractor(getWidgetRepo(), getWidgetDtoReader());

export const getGetWikiPagesInteractor = () => new GetWikiPagesInteractor(getWikiPageRepo());
export const getGetWikiCatalogInteractor = () =>
  new GetWikiCatalogInteractor(getWikiPageRepo(), getWorkspaceSlugResolver());
export const getSearchWikiPagesInteractor = () =>
  new SearchWikiPagesInteractor(getWikiSectionRepo(), "stored", null, sharedWikiSearchOrders);
export const getSearchWikiKnowledgeInteractor = () =>
  new SearchWikiPagesInteractor(getWikiSectionRepo(), "stored", getWikiSemanticRetrieval(), sharedWikiSearchOrders);
export const getSearchExternalizedWikiPagesInteractor = () =>
  new SearchWikiPagesInteractor(
    getWikiSectionRepo(),
    "externalized",
    getWikiSemanticRetrieval(),
    sharedWikiSearchOrders,
    getWorkspaceSlugResolver(),
  );
export const getGetWikiKnowledgeGapsInteractor = () => new GetWikiKnowledgeGapsInteractor(getWikiKnowledgeGapRepo());
export const getPruneWikiKnowledgeGapsInteractor = () =>
  new PruneWikiKnowledgeGapsInteractor(getWikiKnowledgeGapRepo());
export const getSyncStaleWikiSectionsInteractor = () => new SyncStaleWikiSectionsInteractor(getWikiSectionRepo());
export const getGetWikiGraphInteractor = () =>
  new GetWikiGraphInteractor(getWikiGraphRepo(), getRecordRepo(), getRecordAccessPolicy());
export const getGetWikiPageLinksInteractor = () =>
  new GetWikiPageLinksInteractor(getWikiGraphRepo(), getRecordRepo(), getRecordAccessPolicy());
export const getGetWikiLinkReportInteractor = () => new GetWikiLinkReportInteractor(getWikiGraphRepo());
export const getPinWikiGraphNodeInteractor = () => new PinWikiGraphNodeInteractor(getWikiGraphRepo());
export const getGetWikiPageInteractor = () => new GetWikiPageInteractor(getWikiPageRepo());
export const getCreateWikiPagesInteractor = () => new CreateWikiPagesInteractor(getWikiPageRepo(), getEventService());
export const getMoveWikiPageInteractor = () => new MoveWikiPageInteractor(getWikiPageRepo());
export const getUpdateWikiPageInteractor = () => new UpdateWikiPageInteractor(getWikiPageRepo(), getEventService());
export const getDeleteWikiPageInteractor = () =>
  new DeleteWikiPageInteractor(getWikiPageRepo(), getEventService(), getTrashRepo());
const getWikiPageProposalRepo = () => new PrismaWikiPageProposalRepo();
export const getProposeWikiPageChangesInteractor = () =>
  new ProposeWikiPageChangesInteractor(getWikiPageProposalRepo());
export const getGetWikiPageProposalsInteractor = () => new GetWikiPageProposalsInteractor(getWikiPageProposalRepo());
export const getApproveWikiPageProposalInteractor = () =>
  new ApproveWikiPageProposalInteractor(
    getWikiPageProposalRepo(),
    getCreateWikiPagesInteractor(),
    getUpdateWikiPageInteractor(),
    getDeleteWikiPageInteractor(),
  );
export const getRejectWikiPageProposalInteractor = () =>
  new RejectWikiPageProposalInteractor(getWikiPageProposalRepo());
export const getWikiWebsiteCrawlRepo = (): PrismaWikiWebsiteCrawlRepo =>
  new PrismaWikiWebsiteCrawlRepo(getWikiPageRepo());
export const getFailWikiWebsiteCrawlInteractor = () => new FailWikiWebsiteCrawlInteractor(getWikiWebsiteCrawlRepo());
export const getStartWikiHomepageSetupInteractor = () =>
  new StartWikiHomepageSetupInteractor(getWikiPageRepo(), getWikiWebsiteCrawlRepo(), getBackgroundTaskService());
export const getGetWikiHomepageSetupStateInteractor = () =>
  new GetWikiHomepageSetupStateInteractor(getWikiPageRepo(), getWikiWebsiteCrawlRepo(), getWorkspaceSetupRepo());
export const getWikiWebsiteCrawlService = () =>
  new WikiWebsiteCrawlService(
    getWikiWebsiteCrawlRepo(),
    getCreateWikiPagesInteractor(),
    getUpdateWikiPageInteractor(),
    wikiWebsiteNetwork(),
  );
export const getWikiWebsiteSynthesisService = () =>
  new WikiWebsiteSynthesisService(
    getWikiWebsiteCrawlRepo(),
    getAgentUsageService(),
    getCreateWikiPagesInteractor(),
    NO_WIKI_SYNTHESIS_BRIEF,
  );

export const getGetWebhooksInteractor = () =>
  new GetWebhooksInteractor(getWebhookRepo(), getDataViewStateRepo(), "interactive", getQueryParamsPrecheck());
export const getGetWebhooksApiInteractor = () =>
  new GetWebhooksInteractor(getWebhookRepo(), getDataViewStateRepo(), "api", getQueryParamsPrecheck());

export const getUpsertWebhookInteractor = () =>
  new UpsertWebhookInteractor(
    getWebhookRepo(),
    getEventService(),
    getWebhookIdsValidator(),
    getRecordRecipientReader(),
    getPlanLimitsService(),
  );
export const getGetWebhookEventOptionsInteractor = () =>
  new GetWebhookEventOptionsInteractor(getRecordRecipientReader());

export const getGetWebhookByIdInteractor = () => new GetWebhookByIdInteractor(getWebhookRepo());

export const getDeleteWebhookInteractor = () =>
  new DeleteWebhookInteractor(getWebhookRepo(), getEventService(), getWebhookIdsValidator());

export const getGetWebhookDeliveriesInteractor = () =>
  new GetWebhookDeliveriesInteractor(
    getWebhookDeliveryRepo(),
    getDataViewStateRepo(),
    "interactive",
    getQueryParamsPrecheck(),
  );
export const getGetWebhookDeliveriesApiInteractor = () =>
  new GetWebhookDeliveriesInteractor(getWebhookDeliveryRepo(), getDataViewStateRepo(), "api", getQueryParamsPrecheck());
export const getGetWebhookDeliveriesByWebhookInteractor = () =>
  new GetWebhookDeliveriesByWebhookInteractor(getWebhookRepo(), getGetWebhookDeliveriesApiInteractor());

export const getResendWebhookDeliveryInteractor = () =>
  new ResendWebhookDeliveryInteractor(
    getWebhookDeliveryRepo(),
    getBackgroundTaskService(),
    getWebhookDeliveryIdsValidator(),
  );

export const getCreateAuthLinkInteractor = () =>
  new CreateAuthLinkInteractor(
    getMessagingService(),
    getConnectedAccountRepo(),
    getCompanyRepo(),
    getEntitlementService(),
  );

export const getGetMyConnectedAccountsInteractor = () =>
  new GetMyConnectedAccountsInteractor(getConnectedAccountRepo());
export const getGetMessagingAccountsStateInteractor = () =>
  new GetMessagingAccountsStateInteractor(getConnectedAccountRepo(), getPermissionService(), getCompanyRepo());

export const getCountChannelsNeedingActionInteractor = () =>
  new CountChannelsNeedingActionInteractor(getConnectedAccountRepo());

export const getGetMyConnectedAccountsApiInteractor = () =>
  new GetMyConnectedAccountsApiInteractor(getConnectedAccountRepo());

export const getGetMyConnectedAccountsContextInteractor = () =>
  new GetMyConnectedAccountsContextInteractor(getConnectedAccountRepo());

export const getDeleteConnectedAccountInteractor = () =>
  new DeleteConnectedAccountInteractor(
    getConnectedAccountRepo(),
    getMessagingService(),
    getEventService(),
    getUnipileWebhookRepo(),
  );

export const getResyncConnectedAccountInteractor = () =>
  new ResyncConnectedAccountInteractor(
    getConnectedAccountRepo(),
    getBackgroundTaskService(),
    getEventService(),
    getEntitlementService(),
  );

export const getReconnectConnectedAccountInteractor = () =>
  new ReconnectConnectedAccountInteractor(getConnectedAccountRepo(), getMessagingService(), getEntitlementService());

export const getDeleteAccountsForPlanInteractor = () =>
  new DeleteAccountsForPlanInteractor(
    getConnectedAccountRepo(),
    getUserRepo(),
    getDeleteAccountForBillingService(),
    getEmailService(),
    getWorkspaceSlugResolver(),
    getEventService(),
  );

export const getResyncThreadInteractor = () =>
  new ResyncThreadInteractor(
    getMessagingRepo(),
    getMessagingService(),
    getEntitlementService(),
    getProviderAvatarService,
    getUnipileWebhookRepo(),
  );

export const getMoveEmailThreadInteractor = () =>
  new MoveEmailThreadInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getMessagingService(),
    getEntitlementService(),
  );

export const getSetConnectedAccountVisibilityInteractor = () =>
  new SetConnectedAccountVisibilityInteractor(getConnectedAccountRepo(), getEventService(), getEntitlementService());

export const getSetSelectedFoldersInteractor = () =>
  new SetSelectedFoldersInteractor(getConnectedAccountRepo(), getBackgroundTaskService(), getEntitlementService());

export const getBackfillEmailsInteractor = () =>
  new BackfillEmailsInteractor(
    getConnectedAccountRepo(),
    getMessagingService(),
    getMessagingRepo(),
    getProviderAvatarService,
  );

export const getSweepEmailPresenceInteractor = () =>
  new SweepEmailPresenceInteractor(
    getConnectedAccountRepo(),
    getMessagingService(),
    getMessagingRepo(),
    getThreadRecordsRepo(),
  );

export const getDispatchEmailPresenceSweepsInteractor = () =>
  new DispatchEmailPresenceSweepsInteractor(getConnectedAccountRepo(), getBackgroundTaskService());

export const getBackfillChatsInteractor = () =>
  new BackfillChatsInteractor(
    getConnectedAccountRepo(),
    getMessagingService(),
    getMessagingRepo(),
    getProviderAvatarService,
  );

export const getBackfillCalendarsInteractor = () =>
  new BackfillCalendarsInteractor(getConnectedAccountRepo(), getMessagingService(), getCalendarRepo());

export const getPrepareBackfillInteractor = () =>
  new PrepareBackfillInteractor(getConnectedAccountRepo(), getMessagingService());

export const getClaimBackfillInteractor = () => new ClaimBackfillInteractor(getConnectedAccountRepo());
export const getReleaseBackfillClaimInteractor = () => new ReleaseBackfillClaimInteractor(getConnectedAccountRepo());

export const getRefreshInboxInteractor = () =>
  new RefreshInboxInteractor(
    getConnectedAccountRepo(),
    getPrepareBackfillInteractor(),
    getBackfillChatsInteractor(),
    getBackfillEmailsInteractor(),
    getEntitlementService(),
  );

export const getProcessMessageNewWebhookInteractor = () =>
  new ProcessMessageNewWebhookInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getEventService(),
    getProviderAvatarService,
  );
export const getProcessMessageDeleteWebhookInteractor = () =>
  new ProcessMessageDeleteWebhookInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessMessageReactionWebhookInteractor = () =>
  new ProcessMessageReactionWebhookInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessEmailNewWebhookInteractor = () =>
  new ProcessEmailNewWebhookInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getEventService(),
    getProviderAvatarService,
    getMessagingService(),
  );
export const getProcessEmailDeleteWebhookInteractor = () =>
  new ProcessEmailDeleteWebhookInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getEventService(),
    getMessagingService(),
    getUnipileWebhookRepo(),
  );
export const getProcessEmailFolderWebhookInteractor = () =>
  new ProcessEmailFolderWebhookInteractor(getConnectedAccountRepo(), getMessagingService());
export const getProcessChatUpdateWebhookInteractor = () =>
  new ProcessChatUpdateWebhookInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessChatDeleteWebhookInteractor = () =>
  new ProcessChatDeleteWebhookInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessRelationWebhookInteractor = () =>
  new ProcessRelationWebhookInteractor(getConnectedAccountRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessCalendarUpsertWebhookInteractor = () =>
  new ProcessCalendarUpsertWebhookInteractor(getCalendarRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessCalendarDeleteWebhookInteractor = () =>
  new ProcessCalendarDeleteWebhookInteractor(getCalendarRepo(), getConnectedAccountRepo(), getEventService());
export const getProcessCalendarEventUpsertWebhookInteractor = () =>
  new ProcessCalendarEventUpsertWebhookInteractor(
    getCalendarRepo(),
    getConnectedAccountRepo(),
    getEventService(),
    getBookingEventSync(),
  );
export const getProcessCalendarEventDeleteWebhookInteractor = () =>
  new ProcessCalendarEventDeleteWebhookInteractor(
    getCalendarRepo(),
    getConnectedAccountRepo(),
    getEventService(),
    getBookingEventSync(),
  );
export const getGetCalendarsInteractor = () =>
  new GetCalendarsInteractor(
    getCalendarRepo(),
    getDataViewStateRepo(),
    "interactive",
    getQueryParamsPrecheck(),
    getEntitlementService(),
  );
export const getGetCalendarsApiInteractor = () =>
  new GetCalendarsInteractor(
    getCalendarRepo(),
    getDataViewStateRepo(),
    "api",
    getQueryParamsPrecheck(),
    getEntitlementService(),
  );
export const getGetCalendarByIdInteractor = () =>
  new GetCalendarByIdInteractor(getCalendarRepo(), getEntitlementService());
export const getGetCalendarEventsApiInteractor = () =>
  new GetCalendarEventsInteractor(
    getCalendarEventsRepo(),
    getDataViewStateRepo(),
    "api",
    getQueryParamsPrecheck(),
    getEntitlementService(),
  );
export const getGetCalendarEventByIdInteractor = () =>
  new GetCalendarEventByIdInteractor(getCalendarEventsRepo(), getEntitlementService());

const getCalendarWriteAccessRepo = () => new PrismaCalendarWriteAccessRepo();
const getCalendarEventLinkRepo = () => new PrismaCalendarEventLinkRepo();
const getBookingRepo = () => new PrismaBookingRepo();
const getCalendarEventWriter = () => new CalendarEventWriter(getMessagingService(), getCalendarRepo());
const getBusyTimeReader = () => new BusyTimeReader(new PrismaPlannerPersonalEventsRepo("own"));
const runAsBookingHost: HostRunner = (userId, work) => publicTenant.run(userId, work, () => Promise.resolve(null));
const getLiveBusyReader = () => new LiveBusyReader(getCalendarWriteAccessRepo(), getMessagingService());
const getBookingAvailability = () =>
  new BookingAvailability(getBusyTimeReader(), getBookingRepo(), runAsBookingHost, getLiveBusyReader());
export const getReadBookingImageInteractor = () => new ReadBookingImageInteractor(getBookingRepo());
const getBookingAnnouncer = () =>
  new BookingAnnouncer(getEventService(), getNotificationService(), async (locale, kind, values) => {
    const t = await getTranslator(locale, "Booking.hostNotice");
    const title =
      kind === "booked"
        ? t("bookedTitle", { name: values.name })
        : kind === "cancelled"
          ? t("cancelledTitle", { name: values.name })
          : t("rescheduledTitle", { name: values.name });
    const body = t("body", { page: values.page, when: values.when });

    return { title, body: values.reason ? `${body} ${t("reason", { reason: values.reason })}` : body };
  });
const getBookingMailer = () => new BookingMailer(getEmailService(), env.BASE_URL);
const getBookingEventSync = () =>
  new BookingEventSync(
    getBookingRepo(),
    getBookingAnnouncer(),
    getMeetingRecordService(),
    runAsBookingHost,
    getBookingMailer(),
  );
const getHostedBookingAccess = () => new HostedBookingAccess(getBookingRepo(), getBookingRepo());
export const getSendBookingRemindersInteractor = () =>
  new SendBookingRemindersInteractor(getBookingRepo(), getBookingMailer());
export const getGetHostedBookingSlotsInteractor = () =>
  new GetHostedBookingSlotsInteractor(getHostedBookingAccess(), getBookingAvailability(), getEntitlementService());
export const getCancelHostedBookingInteractor = () =>
  new CancelHostedBookingInteractor(
    getHostedBookingAccess(),
    getBookingRepo(),
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getBookingAnnouncer(),
    getBookingMailer(),
    runAsBookingHost,
    getEntitlementService(),
  );
export const getRescheduleHostedBookingInteractor = () =>
  new RescheduleHostedBookingInteractor(
    getHostedBookingAccess(),
    getBookingAvailability(),
    getBookingRepo(),
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getMeetingRecordService(),
    getBookingAnnouncer(),
    getBookingMailer(),
    runAsBookingHost,
    getEntitlementService(),
  );
const getMeetingRecordService = (mutate = getMutateRecordInteractor()) =>
  new MeetingRecordService({
    model: getGetRecordModelInteractor(),
    read: getGetRecordInteractor(),
    mutate,
    people: getRecordRepo(),
  });
export const getGetMeetingOptionsInteractor = () =>
  new GetMeetingOptionsInteractor(getCalendarWriteAccessRepo(), getMeetingRecordService(), getEntitlementService());
export const getGetFreeSlotsInteractor = () => new GetFreeSlotsInteractor(getBusyTimeReader(), getEntitlementService());
export const getScheduleMeetingInteractor = (records = getMeetingRecordService()) =>
  new ScheduleMeetingInteractor(
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getCalendarEventLinkRepo(),
    records,
    getEntitlementService(),
  );
export const getScheduleMeetingInAppInteractor = () =>
  getScheduleMeetingInteractor(getMeetingRecordService(getMutateRecordInAppInteractor()));
export const getUpdateMeetingInteractor = () =>
  new UpdateMeetingInteractor(
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getCalendarEventLinkRepo(),
    getEntitlementService(),
    getBookingEventSync(),
  );
export const getCancelMeetingInteractor = () =>
  new CancelMeetingInteractor(
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getBookingEventSync(),
    getEntitlementService(),
  );
export const getGetUpcomingBookingsInteractor = () =>
  new GetUpcomingBookingsInteractor(getBookingRepo(), getEntitlementService());
export const getGetBookingLinksInteractor = () =>
  new GetBookingLinksInteractor(getBookingRepo(), getEntitlementService(), env.BASE_URL, getCalendarWriteAccessRepo());
export const getGetWorkspaceBookingLinksInteractor = () =>
  new GetWorkspaceBookingLinksInteractor(
    getBookingRepo(),
    getEntitlementService(),
    env.BASE_URL,
    getBookingAvailability(),
    getCalendarWriteAccessRepo(),
  );
export const getGetBookingLinkByIdInteractor = () =>
  new GetBookingLinkByIdInteractor(
    getBookingRepo(),
    getEntitlementService(),
    env.BASE_URL,
    getCalendarWriteAccessRepo(),
  );
export const getSaveBookingLinkInteractor = () =>
  new SaveBookingLinkInteractor(
    getBookingRepo(),
    getCalendarWriteAccessRepo(),
    getMeetingRecordService(),
    getEntitlementService(),
    env.BASE_URL,
  );
export const getDeleteBookingLinkInteractor = () =>
  new DeleteBookingLinkInteractor(getBookingRepo(), getEntitlementService());
export const getPruneBookingsInteractor = () => new PruneBookingsInteractor(getBookingRepo());

const publicTenant = new PublicTenant(getUserService());
const bookingAccessSettings = {
  authSecret: env.BETTER_AUTH_SECRET,
  locale: () => resolveUserLocale(getTenantUser()),
};
const publicBookingReadAccess = new PublicBookingAccess(
  getBookingRepo(),
  publicTenant,
  { perLink: new TokenBucketRateLimiter(300, MINUTE_MS), perVisitor: new TokenBucketRateLimiter(60, MINUTE_MS) },
  () => getEntitlementService(),
  () => getPermissionService(),
  () => getCalendarWriteAccessRepo(),
  bookingAccessSettings,
);
const publicBookingSubmitAccess = new PublicBookingAccess(
  getBookingRepo(),
  publicTenant,
  {
    perLink: new TokenBucketRateLimiter(30, 10 * MINUTE_MS),
    perVisitor: new TokenBucketRateLimiter(5, 10 * MINUTE_MS),
  },
  () => getEntitlementService(),
  () => getPermissionService(),
  () => getCalendarWriteAccessRepo(),
  bookingAccessSettings,
);
const publicBookingChangeAccess = new PublicBookingAccess(
  getBookingRepo(),
  publicTenant,
  {
    perLink: new TokenBucketRateLimiter(60, 10 * MINUTE_MS),
    perVisitor: new TokenBucketRateLimiter(20, 10 * MINUTE_MS),
  },
  () => getEntitlementService(),
  () => getPermissionService(),
  () => getCalendarWriteAccessRepo(),
  bookingAccessSettings,
);
export const getReadPublicBookingInteractor = () =>
  new ReadPublicBookingInteractor(publicBookingReadAccess, getMeetingRecordService());
export const getReadPublicBookingSlotsInteractor = () =>
  new ReadPublicBookingSlotsInteractor(publicBookingReadAccess, getBookingAvailability());
export const getSubmitPublicBookingInteractor = () =>
  new SubmitPublicBookingInteractor(
    publicBookingSubmitAccess,
    getBookingAvailability(),
    getBookingRepo(),
    getCalendarEventWriter(),
    getCalendarEventLinkRepo(),
    getMeetingRecordService(),
    getEventService(),
    getBookingAnnouncer(),
    env.BASE_URL,
    getBookingMailer(),
  );
export const getReadPublicBookingManageInteractor = () =>
  new ReadPublicBookingManageInteractor(publicBookingReadAccess, getCalendarWriteAccessRepo());
export const getReadPublicBookingManageSlotsInteractor = () =>
  new ReadPublicBookingManageSlotsInteractor(publicBookingReadAccess, getBookingAvailability());
export const getCancelPublicBookingInteractor = () =>
  new CancelPublicBookingInteractor(
    publicBookingChangeAccess,
    getBookingRepo(),
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getBookingAnnouncer(),
    getBookingMailer(),
  );
export const getReschedulePublicBookingInteractor = () =>
  new ReschedulePublicBookingInteractor(
    publicBookingChangeAccess,
    getBookingAvailability(),
    getBookingRepo(),
    getCalendarWriteAccessRepo(),
    getCalendarEventWriter(),
    getMeetingRecordService(),
    getBookingAnnouncer(),
    getBookingMailer(),
  );
export const getProcessAccountAddWebhookInteractor = () =>
  new ProcessAccountAddWebhookInteractor(
    getMessagingService(),
    getConnectedAccountRepo(),
    getUserRepo(),
    getBackgroundTaskService(),
    getEventService(),
    getOnboardingFunnelRepo(),
  );
export const getProcessAccountReadyWebhookInteractor = () =>
  new ProcessAccountReadyWebhookInteractor(
    getConnectedAccountRepo(),
    getBackgroundTaskService(),
    getMessagingService(),
  );
export const getProcessAccountReconnectWebhookInteractor = () =>
  new ProcessAccountReconnectWebhookInteractor(
    getMessagingService(),
    getConnectedAccountRepo(),
    getBackgroundTaskService(),
    getEventService(),
  );
export const getProcessAccountRemoveWebhookInteractor = () =>
  new ProcessAccountRemoveWebhookInteractor(getConnectedAccountRepo());
export const getProcessAccountStatusWebhookInteractor = () =>
  new ProcessAccountStatusWebhookInteractor(getConnectedAccountRepo(), getMessagingService());

export const getRefreshConnectedAccountStatusesInteractor = () =>
  new RefreshConnectedAccountStatusesInteractor(getConnectedAccountRepo(), getMessagingService());

export const getProcessUnipileWebhookInteractor = () => {
  const messageNew = getProcessMessageNewWebhookInteractor();
  const emailNew = getProcessEmailNewWebhookInteractor();
  const accountStatus = getProcessAccountStatusWebhookInteractor();
  const calendarUpsert = getProcessCalendarUpsertWebhookInteractor();
  const calendarEventUpsert = getProcessCalendarEventUpsertWebhookInteractor();
  const relation = getProcessRelationWebhookInteractor();

  const ignoreEvent = { invoke: () => Promise.resolve() };
  const emailFolder = getProcessEmailFolderWebhookInteractor();

  const handlers: UnipileWebhookHandlerMap = {
    "message.new": messageNew,
    "message.update": messageNew,
    "message.delete": getProcessMessageDeleteWebhookInteractor(),
    "message.reaction.new": getProcessMessageReactionWebhookInteractor(),
    "message.reaction.delete": ignoreEvent,
    "message.receipt.read": ignoreEvent,
    "message.receipt.delivery": ignoreEvent,
    "email.new": emailNew,
    "email.new.bounce": emailNew,
    "email.update": ignoreEvent,
    "email.delete": getProcessEmailDeleteWebhookInteractor(),
    "email.draft.new": ignoreEvent,
    "email.draft.delete": ignoreEvent,
    "email.folder.update": emailFolder,
    "email.folder.create": emailFolder,
    "email.folder.delete": emailFolder,
    "tracking.open": ignoreEvent,
    "tracking.click": ignoreEvent,
    "account.add": getProcessAccountAddWebhookInteractor(),
    "account.locked": ignoreEvent,
    "account.unlocked": ignoreEvent,
    "account.initial_sync.running": ignoreEvent,
    "account.initial_sync.failed": ignoreEvent,
    "account.initial_sync.completed": getProcessAccountReadyWebhookInteractor(),
    "account.reconnect": getProcessAccountReconnectWebhookInteractor(),
    "account.remove": getProcessAccountRemoveWebhookInteractor(),
    "account.status.disconnected": accountStatus,
    "account.status.errored": accountStatus,
    "account.status.running": accountStatus,
    "account.status.degraded": accountStatus,
    "account.status.partial": accountStatus,
    "chat.update": getProcessChatUpdateWebhookInteractor(),
    "chat.delete": getProcessChatDeleteWebhookInteractor(),
    "calendar.create": calendarUpsert,
    "calendar.update": calendarUpsert,
    "calendar.delete": getProcessCalendarDeleteWebhookInteractor(),
    "calendar.event.new": calendarEventUpsert,
    "calendar.event.update": calendarEventUpsert,
    "calendar.event.delete": getProcessCalendarEventDeleteWebhookInteractor(),
    "relation.new": relation,
    "follower.new": ignoreEvent,
    "blocked.new": ignoreEvent,
  };

  return new ProcessUnipileWebhookInteractor(getUnipileWebhookRepo(), getConnectedAccountRepo(), handlers);
};

export const getReprocessStuckWebhookEventsInteractor = () =>
  new ReprocessStuckWebhookEventsInteractor(getUnipileWebhookRepo(), getProcessUnipileWebhookInteractor());

export const getPruneInboundEventsInteractor = () => new PruneInboundEventsInteractor(getUnipileWebhookRepo());

export const getSendChatMessageInteractor = () =>
  new SendChatMessageInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getMessagingService(),
    getThreadIdsValidator(),
    getEntitlementService(),
    getStartChatInteractor(),
    getDraftSendGate(),
  );

const getEmailFileAttachments = () =>
  new EmailFileAttachments(getMessagingRepo(), getRecordFileAccessService(), getFileStorageDriver, getRecordFileRepo());

export const getSendEmailInteractor = () =>
  new SendEmailInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getMessagingService(),
    getEntitlementService(),
    getDraftSendGate(),
    getEmailFileAttachments(),
  );

export const getSetConnectedAccountSignatureInteractor = () =>
  new SetConnectedAccountSignatureInteractor(getConnectedAccountRepo(), getEntitlementService());

export const getSaveDraftInteractor = () =>
  new SaveDraftInteractor(
    getMessagingRepo(),
    getConnectedAccountRepo(),
    getEntitlementService(),
    getEmailFileAttachments(),
  );

export const getSaveNewThreadDraftInteractor = () => new SaveNewThreadDraftInteractor(getSaveDraftInteractor());

export const getSaveReplyDraftInteractor = () => new SaveReplyDraftInteractor(getSaveDraftInteractor());

export const getDiscardDraftInteractor = () => new DiscardDraftInteractor(getMessagingRepo(), getEntitlementService());

export const getListReviewDraftsInteractor = () =>
  new ListReviewDraftsInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEntitlementService());

export const getPruneDraftSendsInteractor = () => new PruneDraftSendsInteractor(getMessagingRepo());

export const getStartChatInteractor = () =>
  new StartChatInteractor(
    getConnectedAccountRepo(),
    new StartChatRecordChannelRepo(getRecordRepo()),
    getMessagingService(),
    getMessagingRepo(),
    getEntitlementService(),
    getRecordIdentityReader(),
    getDraftSendGate(),
  );

export const getResolveProviderProfileInteractor = () =>
  new ResolveProviderProfileInteractor(getConnectedAccountRepo(), getMessagingService(), getEntitlementService());

export const getGetMessagingThreadsInteractor = () =>
  new GetMessagingThreadsInteractor(
    getMessagingRepo(),
    getDataViewStateRepo(),
    "interactive",
    getQueryParamsPrecheck(),
    getEntitlementService(),
  );
export const getGetMessagingThreadsApiInteractor = () =>
  new GetMessagingThreadsInteractor(
    getMessagingRepo(),
    getDataViewStateRepo(),
    "api",
    getQueryParamsPrecheck(),
    getEntitlementService(),
  );

export const getReadThreadRecordsInteractor = () =>
  new ReadThreadRecordsInteractor(
    getThreadRecordsRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getEntitlementService(),
  );

export const getMutateThreadRecordsInteractor = () =>
  new MutateThreadRecordsInteractor(
    getThreadRecordsRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getEntitlementService(),
  );

export const getGetMessagingThreadInteractor = () =>
  new GetMessagingThreadInteractor(getMessagingRepo(), getConnectedAccountRepo(), getEntitlementService());

export const getGetMessagingFilterOptionsInteractor = () =>
  new GetMessagingFilterOptionsInteractor(getConnectedAccountRepo(), getEntitlementService());

export const getGetMessageAttachmentInteractor = () =>
  new GetMessageAttachmentInteractor(
    getMessagingRepo(),
    getMessagingService(),
    getEntitlementService(),
    getEmailFileAttachments(),
    getFileStorageDriver,
  );

export const getGetUnreadThreadCountInteractor = () =>
  new GetUnreadThreadCountInteractor(getMessagingRepo(), getEntitlementService());

export const getUpdateThreadInteractor = () =>
  new UpdateThreadInteractor(getMessagingRepo(), getThreadIdsValidator(), getEntitlementService());

export const getUpdateThreadStateInteractor = () => new UpdateThreadStateInteractor(getUpdateThreadInteractor());

const getSocialAccountService = () => new SocialAccountService(getConnectedAccountRepo(), getEntitlementService());

export const getListSocialPostsInteractor = () =>
  new ListSocialPostsInteractor(getSocialAccountService(), getMessagingService());

export const getGetSocialPostInteractor = () =>
  new GetSocialPostInteractor(getSocialAccountService(), getMessagingService());

export const getListSocialPostCommentsInteractor = () =>
  new ListSocialPostCommentsInteractor(getSocialAccountService(), getMessagingService());

export const getListSocialCommentReactionsInteractor = () =>
  new ListSocialCommentReactionsInteractor(getSocialAccountService(), getMessagingService());

export const getListSocialPostReactionsInteractor = () =>
  new ListSocialPostReactionsInteractor(getSocialAccountService(), getMessagingService());

export const getGetSocialProfileInteractor = () =>
  new GetSocialProfileInteractor(getSocialAccountService(), getMessagingService());

export const getListManagedCompanyPagesInteractor = () =>
  new ListManagedCompanyPagesInteractor(getSocialAccountService(), getMessagingService());

const getSalesNavigatorAccountService = () =>
  new SalesNavigatorAccountService(getConnectedAccountRepo(), getEntitlementService());

export const getLinkedinListSalesListsInteractor = () =>
  new LinkedinListSalesListsInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinBrowseSalesListInteractor = () =>
  new LinkedinBrowseSalesListInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinSaveToSalesListInteractor = () =>
  new LinkedinSaveToSalesListInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinSearchSalesNavigatorInteractor = () =>
  new LinkedinSearchSalesNavigatorInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinSearchSalesPeopleInteractor = () =>
  new LinkedinSearchSalesPeopleInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinSearchSalesCompaniesInteractor = () =>
  new LinkedinSearchSalesCompaniesInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getLinkedinListSalesSearchParametersInteractor = () =>
  new LinkedinListSalesSearchParametersInteractor(getSalesNavigatorAccountService(), getMessagingService());

export const getListRelationRequestsInteractor = () =>
  new ListRelationRequestsInteractor(getSocialAccountService(), getMessagingService());

export const getCreateRelationRequestInteractor = () =>
  new CreateRelationRequestInteractor(getSocialAccountService(), getMessagingService());
export const getPublishSocialPostInteractor = () =>
  new PublishSocialPostInteractor(
    getSocialAccountService(),
    getMessagingService(),
    getRecordRepo(),
    getRecordFileAccessService(),
    getFileStorageDriver,
  );

export const getCommentOnSocialPostInteractor = () =>
  new CommentOnSocialPostInteractor(getSocialAccountService(), getMessagingService(), getRecordRepo());

export const getAcceptRelationRequestInteractor = () =>
  new AcceptRelationRequestInteractor(getSocialAccountService(), getMessagingService());

export const getCancelRelationRequestInteractor = () =>
  new CancelRelationRequestInteractor(getSocialAccountService(), getMessagingService());

export const getSearchRecordsInteractor = () => new SearchRecordsInteractor(getRecordRepo(), getRecordAccessPolicy());
export const getResolveRecordSearchInteractor = () =>
  new ResolveRecordSearchInteractor(getRecordRepo(), getRecordAccessPolicy());

export const getUpsertP13nInteractor = () => new UpsertP13nInteractor(getP13nRepo());

export const getGetP13nInteractor = () => new GetP13nInteractor(getP13nRepo());

export const getRecordViewPolicy = () => new RecordViewPolicy(getRecordRepo(), getRecordAccessPolicy());

export const getUpsertDataViewInteractor = () =>
  new UpsertDataViewInteractor(getDataViewRepo(), getP13nRepo(), getRecordViewPolicy(), getWidgetRepo());

export const getDeleteDataViewInteractor = () =>
  new DeleteDataViewInteractor(getDataViewRepo(), getP13nRepo(), getTrashRepo(), getRecordViewPolicy());

export const getSaveDataViewStateInteractor = () =>
  new SaveDataViewStateInteractor(getDataViewRepo(), getP13nRepo(), getRecordViewPolicy());

export const getSelectDataViewInteractor = () =>
  new SelectDataViewInteractor(getDataViewRepo(), getP13nRepo(), getRecordViewPolicy());

export const getShareDataViewInteractor = () =>
  new ShareDataViewInteractor(getDataViewRepo(), getRecordViewPolicy(), getManagePublicLinkInteractor());

export const getHideSharedDataViewInteractor = () => new HideSharedDataViewInteractor(getDataViewRepo(), getP13nRepo());

export const getGetDataViewShareOptionsInteractor = () => new GetDataViewShareOptionsInteractor(getDataViewRepo());

export const getResetDataViewStateInteractor = () =>
  new ResetDataViewStateInteractor(getDataViewRepo(), getRecordViewPolicy());

export const getFeedbackCreator = () => new FeedbackCreator(getEmailService());

export const getSendFeedbackInteractor = () => new SendFeedbackInteractor(getFeedbackCreator());

const contactInquiryLimiters = {
  perVisitor: new TokenBucketRateLimiter(
    CONTACT_INQUIRY_LIMITS.perVisitor.capacity,
    CONTACT_INQUIRY_LIMITS.perVisitor.windowMs,
  ),
  overall: new TokenBucketRateLimiter(CONTACT_INQUIRY_LIMITS.overall.capacity, CONTACT_INQUIRY_LIMITS.overall.windowMs),
};
export const getSendContactInquiryInteractor = () =>
  new SendContactInquiryInteractor(getEmailService(), contactInquiryLimiters);

export const getCreateApiKeyInteractor = () => new CreateApiKeyInteractor(getAuthService(), getWorkspacePlanService());

export const getGetApiKeysInteractor = () => new GetApiKeysInteractor(getAuthService());

export const getDeleteApiKeyInteractor = () => new DeleteApiKeyInteractor(getAuthService());

export const getGetConnectedAppsInteractor = () =>
  new GetConnectedAppsInteractor(new PrismaConnectedAppRepo(), getAuthService());

export const getDisconnectConnectedAppInteractor = () => new DisconnectConnectedAppInteractor(getAuthService());
export const getAuthorizeMcpConnectionInteractor = () => new AuthorizeMcpConnectionInteractor();

export const getCreateCheckoutSessionInteractor = () =>
  new CreateCheckoutSessionInteractor(
    getSubscriptionService(),
    getCompanyRepo(),
    getUserRepo(),
    getCompanyRepo(),
    getUserRepo(),
  );

export const getAbandonCheckoutInteractor = () => new AbandonCheckoutInteractor(getCompanyRepo());

export const getProcessLemonSqueezyWebhookInteractor = () =>
  new ProcessLemonSqueezyWebhookInteractor(
    getCompanyRepo(),
    getSubscriptionService(),
    getDeleteAccountsForPlanInteractor(),
    getEmailService(),
    getFreePlanPauseService(),
    getOnboardingFunnelRepo(),
  );

export const getGetSubscriptionInteractor = () =>
  new GetSubscriptionInteractor(getCompanyRepo(), getUserRepo(), getUserRepo());

export const getGetBillingPortalUrlInteractor = () =>
  new GetBillingPortalUrlInteractor(getCompanyRepo(), getSubscriptionService());

export const getRefreshSubscriptionInteractor = () =>
  new RefreshSubscriptionInteractor(
    getCompanyRepo(),
    getSubscriptionService(),
    getDeleteAccountsForPlanInteractor(),
    getFreePlanPauseService(),
  );

export const getSendTrialExtensionOfferInteractor = () =>
  new SendTrialExtensionOfferInteractor(getUserRepo(), getEmailService());

export const getDeactivateUsersAfterSubscriptionGracePeriodInteractor = () =>
  new DeactivateUsersAfterSubscriptionGracePeriodInteractor(
    getUserRepo(),
    getEmailService(),
    getReleaseOwnerRoutinesInteractor(),
  );

export const getDeleteConnectedAccountsForExpiredTrialsInteractor = () =>
  new DeleteConnectedAccountsForExpiredTrialsInteractor(getConnectedAccountRepo(), getDeleteAccountForBillingService());

export const getDeleteConnectedAccountsForInactiveOwnersInteractor = () =>
  new DeleteConnectedAccountsForInactiveOwnersInteractor(
    getConnectedAccountRepo(),
    getDeleteAccountForBillingService(),
  );

export const getDeleteOrphanedUnipileAccountsInteractor = () =>
  new DeleteOrphanedUnipileAccountsInteractor(getConnectedAccountRepo(), getMessagingService());

export const getSendLegalDocumentNoticesInteractor = () =>
  new SendLegalDocumentNoticesInteractor(getUserRepo(), getEventLogRepo(), getEmailService(), getEventService());

export const getExpireAdAttributionInteractor = () => new ExpireAdAttributionInteractor(getUserRepo());

export const getGetLegalStatusInteractor = () => new GetLegalStatusInteractor(getEventLogRepo());

export const getAcceptLegalDocumentsInteractor = () =>
  new AcceptLegalDocumentsInteractor(getEventLogRepo(), getEventService());

export const getDeliverWebhookInteractor = () =>
  new DeliverWebhookInteractor(
    getWebhookDeliveryRepo(),
    getRecordRecipientReader(),
    getWebhookTransport(),
    getWebhookOwnerGuard(),
  );

export const getReviewWebhookOwnersInteractor = () => new ReviewWebhookOwnersInteractor(getWebhookOwnerGuard());

export const getCreateSupportTicketInteractor = () => new CreateSupportTicketInteractor(getFeedbackCreator());

export const getAgentUsageService = () => new AgentUsageService(getAgentChatRepo());
export const getDraftCalculationInteractor = () =>
  new DraftCalculationInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getAgentUsageService(),
    getEntitlementService(),
  );
export const getReconcileRetrievalReservationsInteractor = () =>
  new ReconcileRetrievalReservationsInteractor(getAgentUsageService());

export const getAgentTemplateRules = () =>
  new AgentTemplateRules(getWorkspaceSetupRepo(), getRecordRepo(), getGetAutomationRulesInteractor(), getCompanyRepo());

export const getSendAgentMessageInteractor = () =>
  new SendAgentMessageInteractor(
    getAgentChatRepo(),
    getAgentUsageService(),
    getEntitlementService(),
    getBackgroundTaskService(),
    getDiscoverRecordTypesInteractor(),
    getGetWikiCatalogInteractor(),
    getUserService(),
    getWikiWebsiteCrawlRepo(),
    getAgentChatFileService(),
    getAgentTemplateRules(),
  );

export const getGetRoutinesInteractor = () =>
  new GetRoutinesInteractor(getRoutineRepo(), getDataViewStateRepo(), "interactive", getQueryParamsPrecheck());

export const getGetRoutinesApiInteractor = () =>
  new GetRoutinesInteractor(getRoutineRepo(), getDataViewStateRepo(), "api", getQueryParamsPrecheck());

export const getGetRoutineByIdInteractor = () => new GetRoutineByIdInteractor(getRoutineRepo());

export const getGetRoutineRunsInteractor = () => new GetRoutineRunsInteractor(getRoutineRepo());

export const getUpsertRoutineInteractor = () =>
  new UpsertRoutineInteractor(getRoutineRepo(), getCompanyRepo(), getEventService());

export const getDeleteRoutineInteractor = () =>
  new DeleteRoutineInteractor(getRoutineRepo(), getEventService(), getTrashRepo());

export const getPauseRoutineInteractor = () => new PauseRoutineInteractor(getRoutineRepo(), getEventService());

export const getRunRoutineNowInteractor = () =>
  new RunRoutineNowInteractor(getRoutineRepo(), getBackgroundTaskService(), getAgentUsageService());

export const getStartRoutineRunInteractor = () =>
  new StartRoutineRunInteractor(
    getRoutineRepo(),
    getAgentChatRepo(),
    getSendAgentMessageInteractor(),
    getRoutineEventAccessRepo(),
  );

export const getFailRoutineRunInteractor = () => new FailRoutineRunInteractor(getRoutineRepo());

export const getSweepDueRoutinesInteractor = () =>
  new SweepDueRoutinesInteractor(getRoutineRepo(), getBackgroundTaskService());

export const getReconcileRoutineRunsInteractor = () => new ReconcileRoutineRunsInteractor(getRoutineRepo());

export const getReleaseOwnerRoutinesInteractor = () =>
  new ReleaseOwnerRoutinesInteractor(
    getRoutineRepo(),
    getReconcileRoutineRunsInteractor(),
    getAutomationRuleRepo(),
    getAgentRunnerRevocation(),
    getWebhookOwnerGuard(),
  );

export const getPruneRoutineRunsInteractor = () => new PruneRoutineRunsInteractor(getRoutineRepo());

const getRecordSuggestionSignals = () =>
  new RecordSuggestionSignals(getRecordRepo(), getRecordAccessPolicy(), getWorkspaceSetupRepo());

export const getGetAgentConfigInteractor = () =>
  new GetAgentConfigInteractor(
    getAgentChatRepo(),
    getAgentUsageService(),
    getEntitlementService(),
    getRecordSuggestionSignals(),
  );

export const getGetContactsStepInteractor = () => new GetContactsStepInteractor(getRecordSuggestionSignals());

export const getRespondToApprovalInteractor = () =>
  new RespondToApprovalInteractor(getAgentChatRepo(), getEntitlementService(), getBackgroundTaskService());

export const getRespondToUiCommandInteractor = () =>
  new RespondToUiCommandInteractor(getAgentChatRepo(), getEntitlementService(), getBackgroundTaskService());

export const getCancelAgentTurnInteractor = () =>
  new CancelAgentTurnInteractor(getAgentChatRepo(), getEntitlementService(), getBackgroundTaskService());

export const getGetAgentRunStreamInteractor = () =>
  new GetAgentRunStreamInteractor(getAgentChatRepo(), getEntitlementService());

export const getGetAgentConversationInteractor = () =>
  new GetAgentConversationInteractor(getAgentChatRepo(), getEntitlementService());

export const getListAgentConversationsInteractor = () =>
  new ListAgentConversationsInteractor(getAgentChatRepo(), getEntitlementService());

export const getDeleteAgentConversationInteractor = () =>
  new DeleteAgentConversationInteractor(getAgentChatRepo(), getEntitlementService(), getAgentChatFileService());

export const getArchiveAgentConversationInteractor = () =>
  new ArchiveAgentConversationInteractor(getAgentChatRepo(), getEntitlementService());

export const getRestoreAgentConversationInteractor = () =>
  new RestoreAgentConversationInteractor(getAgentChatRepo(), getEntitlementService());

export const getCreateChatSupportTicketInteractor = () =>
  new CreateChatSupportTicketInteractor(getAgentChatRepo(), getFeedbackCreator());

export const getGetOperatorConsoleVisibilityInteractor = () =>
  new GetOperatorConsoleVisibilityInteractor(getOperatorAccessService());

export const getGetHostedAiOperatorOverviewInteractor = () =>
  new GetHostedAiOperatorOverviewInteractor(getOperatorRepo(), getOperatorRepo());

export const getUpdateEnterpriseFileStorageInteractor = () =>
  new UpdateEnterpriseFileStorageInteractor(getOperatorRepo());
export const getUpdateHostedAiEnterpriseAllowanceInteractor = () =>
  new UpdateHostedAiEnterpriseAllowanceInteractor(getOperatorRepo());

export const getDeleteOperatorWorkspaceInteractor = () =>
  new DeleteOperatorWorkspaceInteractor(getOperatorRepo(), getBackgroundTaskService());

export const getUpdateOperatorSubscriptionTermsInteractor = () =>
  new UpdateOperatorSubscriptionTermsInteractor(getOperatorRepo());

export const getGetOperatorWorkspaceStatsInteractor = () =>
  new GetOperatorWorkspaceStatsInteractor(getOperatorRepo(), getOperatorRepo());

export const getUpdateOperatorWorkspaceTagsInteractor = () =>
  new UpdateOperatorWorkspaceTagsInteractor(getOperatorRepo());

export const getGetOperatorWorkspaceTagsInteractor = () => new GetOperatorWorkspaceTagsInteractor(getOperatorRepo());

export const getCreateAgentCreditAdjustmentInteractor = () =>
  new CreateAgentCreditAdjustmentInteractor(getOperatorRepo());

export const getGetOperatorUserSummaryInteractor = () =>
  new GetOperatorUserSummaryInteractor(getOperatorRepo(), getOperatorRepo());

export const getGetOperatorUserDetailInteractor = () =>
  new GetOperatorUserDetailInteractor(getOperatorRepo(), getOperatorRepo());

export const getUpdateOperatorUserStatusInteractor = () =>
  new UpdateOperatorUserStatusInteractor(
    getOperatorRepo(),
    getReleaseOwnerRoutinesInteractor(),
    getWelcomeEmailDispatcher(),
  );

export const getOperatorUsersRepo = () => new PrismaOperatorUsersRepo(getAgentChatRepo());

export const getGetOperatorUsersInteractor = () =>
  new GetOperatorUsersInteractor(getOperatorUsersRepo(), getDataViewStateRepo(), getOperatorRepo());

export const getOperatorWorkspacesRepo = () => new PrismaOperatorWorkspacesRepo();

export const getGetOperatorWorkspacesInteractor = () =>
  new GetOperatorWorkspacesInteractor(getOperatorWorkspacesRepo(), getDataViewStateRepo(), getOperatorRepo());

export const getOperatorAuditRepo = () => new PrismaOperatorAuditRepo();

export const getGetOperatorAuditLogsInteractor = () =>
  new GetOperatorAuditLogsInteractor(getOperatorAuditRepo(), getDataViewStateRepo(), getOperatorRepo());

export const getOperatorRiskSummaryRepo = () => new PrismaOperatorRiskSummaryRepo();

export const getGetOperatorRiskSummaryInteractor = () =>
  new GetOperatorRiskSummaryInteractor(getOperatorRiskSummaryRepo(), getOperatorRepo());

export const getAdConversionExportRepo = () => new PrismaAdConversionExportRepo();

export const getGetAdConversionExportInteractor = () =>
  new GetAdConversionExportInteractor(getAdConversionExportRepo(), getOperatorRepo());

export const getAdConversionUploadRepo = () => new PrismaAdConversionUploadRepo();

export const getDataManagerTransport = () => new GoogleDataManagerTransport();

export const getAdConversionUploader = () =>
  new AdConversionUploader(
    getAdConversionExportRepo(),
    getAdConversionUploadRepo(),
    getDataManagerTransport(),
    getOperatorRepo(),
  );

export const getUploadAdConversionsInteractor = () => new UploadAdConversionsInteractor(getAdConversionUploader());

export const getUploadAdConversionsSystemInteractor = () =>
  new UploadAdConversionsSystemInteractor(getAdConversionUploader());

export const getOperatorBillingUsageRepo = () => new PrismaOperatorBillingUsageRepo();

export const getGetOperatorBillingUsageInteractor = () =>
  new GetOperatorBillingUsageInteractor(getOperatorBillingUsageRepo(), getOperatorRepo());

export const getUpdateOperatorUserPlatformAccessInteractor = () =>
  new UpdateOperatorUserPlatformAccessInteractor(getOperatorRepo());

export const getCorrectOperatorSubscriptionSnapshotInteractor = () =>
  new CorrectOperatorSubscriptionSnapshotInteractor(getOperatorRepo());

export const getResetOperatorUserCreditsInteractor = () => new ResetOperatorUserCreditsInteractor(getOperatorRepo());

export const getGetRecordPresentationInteractor = () =>
  new GetRecordPresentationInteractor(
    getRecordRepo(),
    getRecordAccessPolicy(),
    getDataViewRepo(),
    getQueryRecordsInteractor(),
  );

export const getRecordWidgetReader = () =>
  new RecordWidgetReader(getRecordRepo(), getQueryRecordMeasureInteractor(), getUserRepo());
export const getPreviewRecordWidgetInteractor = () => new PreviewRecordWidgetInteractor(getRecordWidgetReader());
export const getUpsertRecordWidgetInteractor = () =>
  new UpsertRecordWidgetInteractor(
    getWidgetRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getQueryRecordMeasureInteractor(),
    getRecordWidgetReader(),
    getDataViewStateRepo(),
  );

export const getGetRecordWidgetInteractor = () =>
  new GetRecordWidgetInteractor(
    getWidgetRepo(),
    getRecordWidgetReader(),
    getRecordAccessPolicy(),
    getRecordActivityWidgetReader(),
    getRecordCalendarWidgetReader(),
    getRecordMapWidgetReader(),
  );

const getRecordCalendarWidgetReader = () =>
  new RecordCalendarWidgetReader(getRecordRepo(), getQueryRecordsInteractor(), getQueryRecordMeasureInteractor());
const getRecordMapWidgetReader = () => new RecordMapWidgetReader(getRecordRepo(), getQueryRecordsInteractor());
export const getUpsertRecordCalendarWidgetInteractor = () =>
  new UpsertRecordCalendarWidgetInteractor(
    getWidgetRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordCalendarWidgetReader(),
    getDataViewStateRepo(),
  );
export const getUpsertRecordMapWidgetInteractor = () =>
  new UpsertRecordMapWidgetInteractor(
    getWidgetRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getRecordMapWidgetReader(),
    getDataViewStateRepo(),
  );
export const getPreviewRecordCalendarWidgetInteractor = () =>
  new PreviewRecordCalendarWidgetInteractor(getRecordCalendarWidgetReader(), getRecordAccessPolicy());
export const getPreviewRecordMapWidgetInteractor = () =>
  new PreviewRecordMapWidgetInteractor(getRecordMapWidgetReader(), getRecordAccessPolicy());

export const getWidgetDtoReader = () => new WidgetDtoReader(getWidgetDtoReaders);
export const getRecordActivityWidgetReader = () =>
  new RecordActivityWidgetReader(getRecordRepo(), getGetRecordActivitiesInteractor());
export const getUpsertRecordActivityWidgetInteractor = () =>
  new UpsertRecordActivityWidgetInteractor(
    getWidgetRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getGetRecordActivitiesInteractor(),
    getRecordActivityWidgetReader(),
    getDataViewStateRepo(),
  );

export const getSaveWidgetInteractor = () =>
  new SaveWidgetInteractor(
    getWidgetRepo(),
    getUpsertRecordWidgetInteractor(),
    getUpsertRecordActivityWidgetInteractor(),
    getUpsertRecordCalendarWidgetInteractor(),
    getUpsertRecordMapWidgetInteractor(),
  );

export const getManageDataViewsInteractor = () =>
  new ManageDataViewsInteractor(
    {
      [SURFACE.users]: getUserRepo(),
      [SURFACE.roles]: getRoleRepo(),
      [SURFACE.webhooks]: getWebhookRepo(),
      [SURFACE.webhookDeliveries]: getWebhookDeliveryRepo(),
      [SURFACE.incomingWebhooks]: getIncomingWebhookRepo(),
      [SURFACE.messagingThreads]: getMessagingRepo(),
      [SURFACE.routines]: getAutomationsListComposer(),
    },
    getDataViewStateRepo(),
    getUpsertDataViewInteractor(),
    getSaveDataViewStateInteractor(),
    getSelectDataViewInteractor(),
    getDeleteDataViewInteractor(),
    getQueryParamsPrecheck(),
    getEntitlementService(),
    getRecordViewPolicy(),
    getResetDataViewStateInteractor(),
    getShareDataViewInteractor(),
    getManagePublicLinkInteractor(),
  );
import { MutateThreadRecordsInteractor } from "@/ee/messaging/thread-records/mutate-thread-records.interactor";
import { ReadThreadRecordsInteractor } from "@/ee/messaging/thread-records/read-thread-records.interactor";
import { PrismaThreadRecordsRepo } from "@/ee/messaging/thread-records/prisma-thread-records.repository";
import { AddressLookupCache } from "@/features/addresses/address-lookup-cache";
import { AddressLookupRateLimiter } from "@/features/addresses/address-lookup-rate-limiter";
import { AddressLookupService } from "@/features/addresses/address-lookup.service";
import { LookupAddressInteractor } from "@/features/addresses/lookup-address.interactor";
import { PhotonAddressLookupProvider } from "@/features/addresses/photon-address-lookup.provider";
import { SignedAddressCandidateVerifier } from "@/features/addresses/signed-address-candidate-verifier";
import { VerifyAddressInteractor } from "@/features/addresses/verify-address.interactor";

const addressLookupRateLimiter = new AddressLookupRateLimiter();
const addressLookupCache = new AddressLookupCache();
export const getAddressLookupService = () =>
  new AddressLookupService(
    env.ADDRESS_LOOKUP_URL ? new PhotonAddressLookupProvider(env.ADDRESS_LOOKUP_URL) : null,
    env.BETTER_AUTH_SECRET,
    addressLookupRateLimiter,
    addressLookupCache,
  );
export const getLookupAddressInteractor = () => new LookupAddressInteractor(getAddressLookupService());
export const getVerifyAddressInteractor = () => new VerifyAddressInteractor(getAddressLookupService());
import { ADDRESS_METADATA, addressFormatOf } from "@/features/addresses/address-metadata";
import { PostalCodeCache } from "@/features/addresses/postal-codes/postal-code-cache";
import { downloadPostalCodeFile } from "@/features/addresses/postal-codes/postal-code-download";
import { POSTAL_CODE_LOADER_VERSION } from "@/features/addresses/postal-codes/postal-code-sources";
import { PostalCodeService } from "@/features/addresses/postal-codes/postal-code.service";
import { PrismaPostalCodeRepo } from "@/features/addresses/postal-codes/prisma-postal-code.repository";
import { AddressCheckService } from "@/features/addresses/address-check.service";
import { CheckAddressInteractor } from "@/features/addresses/check-address.interactor";

const postalCodeCache = new PostalCodeCache();
export const getPostalCodeService = () =>
  new PostalCodeService(
    new PrismaPostalCodeRepo(),
    postalCodeCache,
    env.POSTAL_CODE_DATA_URL,
    `${POSTAL_CODE_LOADER_VERSION}:${ADDRESS_METADATA.source.retrievedOn}`,
    addressFormatOf,
    (countryCode) => getBackgroundTaskService().dispatch("load-postal-codes", { countryCode }),
    downloadPostalCodeFile,
  );
const getAddressCheckService = () => new AddressCheckService(getPostalCodeService());
export const getCheckAddressInteractor = () => new CheckAddressInteractor(getAddressCheckService());

import { GetOwnListImportInteractor } from "@/ee/workspace-setup/get-own-list-import.interactor";
import { OwnListImport } from "@/ee/workspace-setup/own-list-import";
import { PrismaWorkspaceSetupRepo } from "@/ee/workspace-setup/prisma-workspace-setup.repository";
import { WorkspaceSetupModelService } from "@/ee/workspace-setup/workspace-setup-model.service";
import { WORKSPACE_SETUP_BUDGETS, type WorkspaceSetupBudgetKind } from "@/ee/workspace-setup/workspace-setup-spend";
import { WorkspaceSetupInterviewService } from "@/ee/workspace-setup/workspace-setup-interview.service";
import { WorkspaceSetupPlanner } from "@/ee/workspace-setup/workspace-setup-planner";
import { WorkspaceSetupBuildService } from "@/ee/workspace-setup/workspace-setup-build.service";
import { StartWorkspaceSetupInteractor } from "@/ee/workspace-setup/start-workspace-setup.interactor";
import { GetUnfinishedSetupInteractor } from "@/ee/workspace-setup/get-unfinished-setup.interactor";
import { GetWorkspaceSetupStatusInteractor } from "@/ee/workspace-setup/get-workspace-setup-status.interactor";
import { SaveWorkspaceSetupAnswersInteractor } from "@/ee/workspace-setup/save-workspace-setup-answers.interactor";
import { RecordWorkspaceSetupQuestionInteractor } from "@/ee/workspace-setup/record-workspace-setup-question.interactor";
import { PlanWorkspaceSetupInteractor } from "@/ee/workspace-setup/plan-workspace-setup.interactor";
import { StartAgentWorkspaceSetupInteractor } from "@/ee/workspace-setup/start-agent-workspace-setup.interactor";
import { BuildAgentWorkspaceSetupInteractor } from "@/ee/workspace-setup/build-agent-workspace-setup.interactor";
import { AdjustWorkspaceSetupInteractor } from "@/ee/workspace-setup/adjust-workspace-setup.interactor";
import { ConfirmWorkspaceSetupInteractor } from "@/ee/workspace-setup/confirm-workspace-setup.interactor";
import { RetryWorkspaceSetupPhaseInteractor } from "@/ee/workspace-setup/retry-workspace-setup-phase.interactor";
import { PrismaExampleRecordRepo } from "@/ee/workspace-setup/prisma-example-record.repository";
import { ExampleRecordsService } from "@/ee/workspace-setup/example-records.service";
import { GetExampleRecordsNoticeInteractor } from "@/ee/workspace-setup/get-example-records-notice.interactor";
import { RemoveExampleRecordsInteractor } from "@/ee/workspace-setup/remove-example-records.interactor";

export const getWorkspaceSetupRepo = () => new PrismaWorkspaceSetupRepo(getOnboardingFunnelRepo());
export const getWorkspaceSetupModelService = (budget: WorkspaceSetupBudgetKind) =>
  new WorkspaceSetupModelService(getAgentUsageService(), WORKSPACE_SETUP_BUDGETS[budget]);
export const getWorkspaceSetupInterviewService = () => {
  const models = getWorkspaceSetupModelService("plan");
  return new WorkspaceSetupInterviewService(
    getWorkspaceSetupRepo(),
    models,
    new WorkspaceSetupPlanner(
      models,
      getRecordRepo(),
      getPreviewRecordConfigurationInteractor(),
      getRecordConfigurationService(),
      getRecordAccessPolicy(),
    ),
  );
};
export const getWorkspaceSetupBuildService = () =>
  new WorkspaceSetupBuildService(
    getWorkspaceSetupRepo(),
    getWorkspaceSetupModelService("build"),
    getRecordRepo(),
    getPreviewRecordConfigurationInteractor(),
    getApplyRecordConfigurationInteractor(),
    getUpsertDataViewInteractor(),
    getSaveWidgetInteractor(),
    getImportSpreadsheetInteractor(),
    getUpdateUserDetailsInteractor(),
    getMutateRecordInteractor(),
    getCreateWikiPagesInteractor(),
    getSavePlannerInteractor(),
    getPostalCodeService(),
    getShareDataViewInteractor(),
    getGetWikiPageInteractor(),
    getUpdateWikiPageInteractor(),
  );
export const getStartWorkspaceSetupInteractor = () =>
  new StartWorkspaceSetupInteractor(
    getWorkspaceSetupRepo(),
    getCompanyRepo(),
    getOnboardingFunnelRepo(),
    getEntitlementService(),
  );
export const getGetWorkspaceSetupStatusInteractor = () =>
  new GetWorkspaceSetupStatusInteractor(getWorkspaceSetupRepo(), getAgentUsageService(), getRecordRepo());
export const getGetUnfinishedSetupInteractor = () =>
  new GetUnfinishedSetupInteractor(getWorkspaceSetupRepo(), getPermissionService());
export const getSaveWorkspaceSetupAnswersInteractor = () =>
  new SaveWorkspaceSetupAnswersInteractor(getWorkspaceSetupRepo());
export const getRecordWorkspaceSetupQuestionInteractor = () =>
  new RecordWorkspaceSetupQuestionInteractor(getWorkspaceSetupRepo());
export const getPlanWorkspaceSetupInteractor = () =>
  new PlanWorkspaceSetupInteractor(getWorkspaceSetupRepo(), getBackgroundTaskService(), getEntitlementService());
export const getAdjustWorkspaceSetupInteractor = () =>
  new AdjustWorkspaceSetupInteractor(
    getWorkspaceSetupRepo(),
    getSaveWorkspaceSetupAnswersInteractor(),
    getPlanWorkspaceSetupInteractor(),
  );
export const getConfirmWorkspaceSetupInteractor = () =>
  new ConfirmWorkspaceSetupInteractor(
    getWorkspaceSetupRepo(),
    getBackgroundTaskService(),
    getCompanyRepo(),
    getRenameWorkspaceInteractor(),
    getEntitlementService(),
  );
export const getStartAgentWorkspaceSetupInteractor = () =>
  new StartAgentWorkspaceSetupInteractor(
    getAuthService(),
    getUserRepo(),
    getWorkspaceSetupRepo(),
    getStartWorkspaceSetupInteractor(),
    getPlanWorkspaceSetupInteractor(),
  );
export const getBuildAgentWorkspaceSetupInteractor = () =>
  new BuildAgentWorkspaceSetupInteractor(getWorkspaceSetupRepo(), getConfirmWorkspaceSetupInteractor());
export const getRetryWorkspaceSetupPhaseInteractor = () =>
  new RetryWorkspaceSetupPhaseInteractor(getWorkspaceSetupRepo(), getBackgroundTaskService(), getEntitlementService());
const getExampleRecordsService = () =>
  new ExampleRecordsService(
    getWorkspaceSetupRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    new PrismaExampleRecordRepo(),
    getRecordSuggestionSignals(),
    getRecordWriteService(),
  );
export const getGetExampleRecordsNoticeInteractor = () =>
  new GetExampleRecordsNoticeInteractor(getExampleRecordsService());
export const getRemoveExampleRecordsInteractor = () =>
  new RemoveExampleRecordsInteractor(getExampleRecordsService(), getMutateRecordInteractor());

import { PrismaPlannerPersonalEventsRepo } from "@/ee/calendar/prisma-planner-personal-events.repository";
import { ReadPlannerInteractor } from "@/features/planner/read-planner.interactor";
import { GetPlannerOptionsInteractor } from "@/features/planner/get-planner-options.interactor";
import { PrismaCalendarSubscriptionRepo } from "@/features/planner/prisma-calendar-subscription.repository";
import { ExportPlannerInteractor } from "@/features/planner/export-planner.interactor";
import { GetCalendarSubscriptionsInteractor } from "@/features/planner/get-calendar-subscriptions.interactor";
import { ManageCalendarSubscriptionsInteractor } from "@/features/planner/manage-calendar-subscriptions.interactor";
import { SavePlannerInteractor } from "@/features/planner/save-planner.interactor";
import { ReadCalendarSubscriptionInteractor } from "@/features/planner/read-calendar-subscription.interactor";
import { CalendarSubscriptionTenant } from "@/features/planner/calendar-subscription-tenant";

const getPlannerPersonalEventsRepo = () => new PrismaPlannerPersonalEventsRepo();
export const getReadPlannerInteractor = () =>
  new ReadPlannerInteractor(
    getGetRecordPresentationInteractor(),
    getPlannerPersonalEventsRepo(),
    getEntitlementService(),
  );
export const getGetPlannerOptionsInteractor = () =>
  new GetPlannerOptionsInteractor(
    getGetRecordModelInteractor(),
    getP13nRepo(),
    getPlannerPersonalEventsRepo(),
    getEntitlementService(),
    getRecordViewPolicy(),
  );
const getCalendarSubscriptionRepo = () => new PrismaCalendarSubscriptionRepo();
export const getExportPlannerInteractor = () =>
  new ExportPlannerInteractor(getReadPlannerInteractor(), getWorkspaceSlugResolver());
export const getGetCalendarSubscriptionsInteractor = () =>
  new GetCalendarSubscriptionsInteractor(getCalendarSubscriptionRepo());
export const getManageCalendarSubscriptionsInteractor = () =>
  new ManageCalendarSubscriptionsInteractor(getCalendarSubscriptionRepo());
export const getSavePlannerInteractor = () =>
  new SavePlannerInteractor(getGetPlannerOptionsInteractor(), getRecordViewPolicy(), getUpsertP13nInteractor());
export const getReadCalendarSubscriptionInteractor = () =>
  new ReadCalendarSubscriptionInteractor(
    new CalendarSubscriptionTenant(getCalendarSubscriptionRepo(), getUserService()),
    getExportPlannerInteractor(),
  );

import { upgradeOfferValues } from "@/ee/subscription/plan-upgrade-offer";
import { PrismaAutomationRuleRepo } from "@/features/automation-rules/prisma-automation-rule.repository";
import { AutomationEffectRunner } from "@/features/automation-rules/automation-effect-runner";
import { RecordRecipientAccess } from "@/features/automation-rules/automation-recipient-access";
import { ReadableDateCandidates } from "@/features/automation-rules/automation-date-candidates";
import { GetAgentRuntimeAvailabilityInteractor } from "@/features/automation-rules/get-agent-runtime-availability.interactor";
import { PrismaAgentJobRepo } from "@/features/agent-jobs/prisma-agent-job.repository";
import { EnqueueAgentJobInteractor } from "@/features/agent-jobs/enqueue-agent-job.interactor";
import { AutomationRunTriggerSource } from "@/features/agent-jobs/agent-job-trigger-source";
import { GetAgentJobsInteractor } from "@/features/agent-jobs/get-agent-jobs.interactor";
import { GetAgentJobInteractor } from "@/features/agent-jobs/get-agent-job.interactor";
import { DiscardAgentJobInteractor } from "@/features/agent-jobs/discard-agent-job.interactor";
import { SweepAgentJobTimeoutsInteractor } from "@/features/agent-jobs/sweep-agent-job-timeouts.interactor";
import { PruneAgentJobsInteractor } from "@/features/agent-jobs/prune-agent-jobs.interactor";
import { PrismaAgentProviderKeyRepo } from "@/ee/agent-keys/prisma-agent-provider-key.repository";
import { AgentOwnKeyPlan } from "@/ee/agent-keys/agent-own-key-plan";
import { FetchAgentProviderKeyValidator } from "@/ee/agent-keys/fetch-agent-provider-key-validator";
import { GetAgentProviderKeysInteractor } from "@/ee/agent-keys/get-agent-provider-keys.interactor";
import { SaveAgentProviderKeyInteractor } from "@/ee/agent-keys/save-agent-provider-key.interactor";
import { DeleteAgentProviderKeyInteractor } from "@/ee/agent-keys/delete-agent-provider-key.interactor";
import { TestAgentProviderKeyInteractor } from "@/ee/agent-keys/test-agent-provider-key.interactor";
import { isAgentChatAvailable } from "@/ee/agent-chat/agent-availability";
import { AgentRuntimeAvailabilityAdapter } from "@/ee/agent-runtime/agent-runtime-availability-source";
import { createOwnKeyModel } from "@/ee/agent-runtime/create-own-key-model";
import { createAgentJobToolkit } from "@/ee/agent-runtime/agent-job-toolset";
import { MateAgentJobCredits } from "@/ee/agent-runtime/mate-agent-job-credits";
import { RunAgentJobInteractor } from "@/ee/agent-runtime/run-agent-job.interactor";
import { AutomationPlanLimitsAdapter } from "@/features/automation-rules/automation-plan-limits";
import { AutomationRuleAdmission } from "@/features/automation-rules/automation-rule-admission";
import { DeleteAutomationRuleInteractor } from "@/features/automation-rules/delete-automation-rule.interactor";
import { DiscardAutomationRuleRunInteractor } from "@/features/automation-rules/discard-automation-rule-run.interactor";
import { GetAutomationRuleRunsInteractor } from "@/features/automation-rules/get-automation-rule-runs.interactor";
import { GetAutomationRuleInteractor } from "@/features/automation-rules/get-automation-rule.interactor";
import { GetAutomationRulesInteractor } from "@/features/automation-rules/get-automation-rules.interactor";
import { AutomationsListComposer } from "@/features/automation-rules/automations-list.composer";
import { ComposeAutomationInteractor } from "@/ee/automation-compose/compose-automation.interactor";
import { HostedComposeModelCaller } from "@/ee/automation-compose/hosted-compose-model-caller";
import { GetAutomationsListInteractor } from "@/features/automation-rules/get-automations-list.interactor";
import { PreviewAutomationRuleInteractor } from "@/features/automation-rules/preview-automation-rule.interactor";
import { RecordAutomationPort } from "@/features/automation-rules/record-automation.port";
import { RunAutomationRuleInteractor } from "@/features/automation-rules/run-automation-rule.interactor";
import { SetAutomationRuleEnabledInteractor } from "@/features/automation-rules/set-automation-rule-enabled.interactor";
import { PruneAutomationRuleRunsInteractor } from "@/features/automation-rules/prune-automation-rule-runs.interactor";
import { SweepAutomationRulesInteractor } from "@/features/automation-rules/sweep-automation-rules.interactor";
import { UpsertAutomationRuleInteractor } from "@/features/automation-rules/upsert-automation-rule.interactor";
import { PrismaNotificationRepo } from "@/features/notifications/prisma-notification.repository";
import { PrismaNotificationPauseRepo } from "@/features/notifications/prisma-notification-pause.repository";
import { EmailNotificationMailer } from "@/features/notifications/email-notification-mailer";
import { GetNotificationPreferencesInteractor } from "@/features/notifications/get-notification-preferences.interactor";
import { GetNotificationsInteractor } from "@/features/notifications/get-notifications.interactor";
import { MarkNotificationsReadInteractor } from "@/features/notifications/mark-notifications-read.interactor";
import { NotificationService } from "@/features/notifications/notification.service";
import { PruneNotificationsInteractor } from "@/features/notifications/prune-notifications.interactor";
import { SendInstantNotificationFallbackInteractor } from "@/features/notifications/send-instant-notification-fallback.interactor";
import { SendNotificationDigestInteractor } from "@/features/notifications/send-notification-digest.interactor";
import { SetNotificationKindOffInteractor } from "@/features/notifications/set-notification-kind-off.interactor";
import { SetNotificationPauseInteractor } from "@/features/notifications/set-notification-pause.interactor";
import { SetNotificationPreferencesInteractor } from "@/features/notifications/set-notification-preferences.interactor";

const getNotificationRepo = () => new PrismaNotificationRepo();
const getNotificationPauseRepo = () => new PrismaNotificationPauseRepo();
const getNotificationMailer = () =>
  new EmailNotificationMailer(getEmailService(), env.BETTER_AUTH_SECRET, getNotificationRepo());
export const getNotificationService = () =>
  new NotificationService(getNotificationRepo(), getNotificationMailer(), () => new Date(), getNotificationPauseRepo());
export const getGetNotificationsInteractor = () => new GetNotificationsInteractor(getNotificationRepo());
export const getMarkNotificationsReadInteractor = () => new MarkNotificationsReadInteractor(getNotificationRepo());
const notificationClock = () => new Date();
export const getGetNotificationPreferencesInteractor = () =>
  new GetNotificationPreferencesInteractor(
    getNotificationRepo(),
    getNotificationPauseRepo(),
    notificationClock,
    getEmailService(),
  );
export const getSetNotificationPreferencesInteractor = () =>
  new SetNotificationPreferencesInteractor(
    getNotificationRepo(),
    getNotificationPauseRepo(),
    notificationClock,
    getEmailService(),
  );
export const getSetNotificationPauseInteractor = () =>
  new SetNotificationPauseInteractor(
    getNotificationRepo(),
    getNotificationPauseRepo(),
    notificationClock,
    getEmailService(),
  );
export const getSetNotificationKindOffInteractor = () =>
  new SetNotificationKindOffInteractor(
    getNotificationRepo(),
    env.BETTER_AUTH_SECRET,
    () => new Date(),
    async () => (await getAuthService().getInteractiveSession())?.user.email ?? null,
  );
export const getSendNotificationDigestInteractor = () =>
  new SendNotificationDigestInteractor(
    getNotificationRepo(),
    getNotificationMailer(),
    Date.now,
    getNotificationPauseRepo(),
  );
export const getSendInstantNotificationFallbackInteractor = () =>
  new SendInstantNotificationFallbackInteractor(
    getNotificationRepo(),
    getNotificationMailer(),
    Date.now,
    getNotificationPauseRepo(),
  );
export const getPruneNotificationsInteractor = () => new PruneNotificationsInteractor(getNotificationRepo());

const getAutomationRuleRepo = (companyId?: string) =>
  new PrismaAutomationRuleRepo(getRecordEventSubscriptionRepo(companyId), companyId);
const getRecordAutomationPort = () =>
  new RecordAutomationPort(getGetRecordModelInteractor(), getGetRecordInteractor(), getMutateRecordInteractor());
const getAutomationPlanLimits = () =>
  new AutomationPlanLimitsAdapter(getPlanLimitsService(), (plan) => upgradeOfferValues(plan));
export const getAgentJobRepo = () => new PrismaAgentJobRepo();
const getAgentProviderKeyRepo = () => new PrismaAgentProviderKeyRepo();
const getAgentOwnKeyPlan = () => new AgentOwnKeyPlan(getPlanLimitsService());
const getAgentRuntimeAvailabilitySource = () =>
  new AgentRuntimeAvailabilityAdapter(
    env.APP_MODE,
    isAgentChatAvailable,
    getPlanLimitsService(),
    getAgentOwnKeyPlan(),
    getAgentProviderKeyRepo(),
    getAgentRunnerRepo(),
    () => getTenantUser().id,
  );
const getMateAgentJobCredits = () => new MateAgentJobCredits(getAgentUsageService());
const getEnqueueAgentJobInteractor = () =>
  new EnqueueAgentJobInteractor(
    getAgentJobRepo(),
    getAgentRuntimeAvailabilitySource(),
    getBackgroundTaskService(),
    getAutomationRunTriggerSource(),
  );
const getAutomationRunTriggerSource = () =>
  new AutomationRunTriggerSource(getAutomationRuleRepo(), getEventLogRepo(), getThreadRecordsRepo());
const getAutomationEffectRunner = () =>
  new AutomationEffectRunner(
    getRecordAutomationPort(),
    getNotificationService(),
    getEventService(),
    getAutomationRuleRepo(),
    getEnqueueAgentJobInteractor(),
    new RecordRecipientAccess((companyId) => createPrismaRecordRepo(companyId), getRecordRecipientRepo()),
  );
export const getAutomationRuleAdmission = () =>
  new AutomationRuleAdmission(getAutomationRuleRepo(), getBackgroundTaskService(), getRecordRecipientReader());
export const getGetAutomationRulesInteractor = () => new GetAutomationRulesInteractor(getAutomationRuleRepo());
const getAutomationsListComposer = () =>
  new AutomationsListComposer(
    getAutomationRuleRepo(),
    env.APP_MODE === "self-hosted" ? null : getRoutineRepo(),
    getPermissionService(),
  );
export const getComposeAutomationInteractor = () =>
  new ComposeAutomationInteractor(
    getRecordAutomationPort(),
    getEntitlementService(),
    new HostedComposeModelCaller(getAgentUsageService()),
  );
export const getGetAutomationsListInteractor = () =>
  new GetAutomationsListInteractor(
    getAutomationsListComposer(),
    getDataViewStateRepo(),
    "interactive",
    getQueryParamsPrecheck(),
  );
export const getGetAutomationRuleInteractor = () => new GetAutomationRuleInteractor(getAutomationRuleRepo());
export const getGetAutomationRuleRunsInteractor = () =>
  new GetAutomationRuleRunsInteractor(getAutomationRuleRepo(), getReadableDateCandidates());
export const getUpsertAutomationRuleInteractor = () =>
  new UpsertAutomationRuleInteractor(
    getAutomationRuleRepo(),
    getRecordAutomationPort(),
    getAutomationPlanLimits(),
    getAgentRuntimeAvailabilitySource(),
    getAgentJobRepo(),
    () => new Date(),
    env.APP_MODE,
  );
export const getSetAutomationRuleEnabledInteractor = () =>
  new SetAutomationRuleEnabledInteractor(getAutomationRuleRepo(), getAutomationPlanLimits(), getAgentJobRepo());
export const getDeleteAutomationRuleInteractor = () =>
  new DeleteAutomationRuleInteractor(getAutomationRuleRepo(), getAgentJobRepo());
const getReadableDateCandidates = () =>
  new ReadableDateCandidates(
    (companyId) => createPrismaRecordRepo(companyId),
    getRecordRecipientRepo(),
    getAutomationRuleRepo(),
  );
export const getPreviewAutomationRuleInteractor = () =>
  new PreviewAutomationRuleInteractor(getAutomationRuleRepo(), getRecordAutomationPort(), getReadableDateCandidates());
export const getRunAutomationRuleInteractor = () =>
  new RunAutomationRuleInteractor(getAutomationRuleRepo(), getAutomationEffectRunner(), getRecordAutomationPort());
export const getDiscardAutomationRuleRunInteractor = () =>
  new DiscardAutomationRuleRunInteractor(getAutomationRuleRepo());
export const getSweepAutomationRulesInteractor = () =>
  new SweepAutomationRulesInteractor(
    getAutomationRuleRepo(),
    getReadableDateCandidates(),
    getBackgroundTaskService(),
    getDiscardAutomationRuleRunInteractor(),
  );
export const getPruneAutomationRuleRunsInteractor = () =>
  new PruneAutomationRuleRunsInteractor(getAutomationRuleRepo());
export const getGetAgentRuntimeAvailabilityInteractor = () =>
  new GetAgentRuntimeAvailabilityInteractor(getAgentRuntimeAvailabilitySource());
export const getGetAgentJobsInteractor = () => new GetAgentJobsInteractor(getAgentJobRepo());
export const getGetAgentJobInteractor = () => new GetAgentJobInteractor(getAgentJobRepo());
export const getRunAgentJobInteractor = () =>
  new RunAgentJobInteractor(
    getAgentJobRepo(),
    getAgentProviderKeyRepo(),
    getAutomationRuleRepo(),
    getMateAgentJobCredits(),
    getAgentOwnKeyPlan(),
    createOwnKeyModel,
    createAgentJobToolkit,
    getBackgroundTaskService(),
  );
export const getDiscardAgentJobInteractor = () => new DiscardAgentJobInteractor(getAgentJobRepo());
export const getSweepAgentJobTimeoutsInteractor = () =>
  new SweepAgentJobTimeoutsInteractor(
    getAgentJobRepo(),
    getBackgroundTaskService(),
    getMateAgentJobCredits(),
    getAgentRunnerRepo(),
  );
export const getPruneAgentJobsInteractor = () => new PruneAgentJobsInteractor(getAgentJobRepo());
export const getGetAgentProviderKeysInteractor = () => new GetAgentProviderKeysInteractor(getAgentProviderKeyRepo());
export const getSaveAgentProviderKeyInteractor = () =>
  new SaveAgentProviderKeyInteractor(
    getAgentProviderKeyRepo(),
    new FetchAgentProviderKeyValidator(),
    getAgentOwnKeyPlan(),
  );
export const getDeleteAgentProviderKeyInteractor = () =>
  new DeleteAgentProviderKeyInteractor(getAgentProviderKeyRepo());
export const getTestAgentProviderKeyInteractor = () =>
  new TestAgentProviderKeyInteractor(getAgentProviderKeyRepo(), new FetchAgentProviderKeyValidator());

import { PrismaPublicLinkRepo } from "@/features/public-link/prisma-public-link.repository";
import { ManagePublicLinkInteractor } from "@/features/public-link/manage-public-link.interactor";
import { ReadPublicLinkInteractor } from "@/features/public-link/read-public-link.interactor";
import type { RecordPresentationReader } from "@/features/public-link/public-list-reader";
import { ReadPublicListRecordsInteractor } from "@/features/public-link/read-public-list-records.interactor";
import { ReadPublicWidgetRecordsInteractor } from "@/features/public-link/read-public-widget-records.interactor";
import { PublicLinkAccess } from "@/features/public-link/public-link-access";
import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { PublicTenant } from "@/core/network/public-tenant";
import { MINUTE_MS } from "@/core/utils/date";
import { GetPublicLinkSettingsInteractor } from "@/features/public-link/get-public-link-settings.interactor";
import { SetPublicLinksAllowedInteractor } from "@/features/public-link/set-public-links-allowed.interactor";

const getPublicLinkRepo = () => new PrismaPublicLinkRepo();

export const getManagePublicLinkInteractor = () =>
  new ManagePublicLinkInteractor(getPublicLinkRepo(), getDataViewRepo(), getRecordViewPolicy(), getEventService(), {
    baseUrl: env.BASE_URL,
    authSecret: env.BETTER_AUTH_SECRET,
  });

const publicLinkAccess = new PublicLinkAccess(
  getPublicLinkRepo(),
  publicTenant,
  { invoke: (data) => getGetWidgetsInteractor().invoke(data) },
  new TokenBucketRateLimiter(120, MINUTE_MS),
  new TokenBucketRateLimiter(60, MINUTE_MS),
  { authSecret: env.BETTER_AUTH_SECRET },
);

const publicRecordReader: RecordPresentationReader = {
  invoke: (input) => getGetRecordPresentationInteractor().invoke(input),
};

export const getReadPublicLinkInteractor = () =>
  new ReadPublicLinkInteractor(
    publicLinkAccess,
    getPublicLinkRepo(),
    { invoke: () => getGetRecordNavigationInteractor().invoke() },
    publicRecordReader,
  );

export const getReadPublicWidgetRecordsInteractor = () =>
  new ReadPublicWidgetRecordsInteractor(publicLinkAccess, publicRecordReader);

export const getReadPublicListRecordsInteractor = () =>
  new ReadPublicListRecordsInteractor(publicLinkAccess, publicRecordReader);

export const getGetPublicLinkSettingsInteractor = () => new GetPublicLinkSettingsInteractor(getCompanyRepo());
export const getSetPublicLinksAllowedInteractor = () =>
  new SetPublicLinksAllowedInteractor(getCompanyRepo(), getEventService());

import { PasskeyCeremonyService } from "@/features/passkey/passkey-ceremony.service";
import { PrismaPasskeyRepo } from "@/features/passkey/prisma-passkey.repository";
import { GetPasskeysInteractor } from "@/features/passkey/get-passkeys.interactor";
import { StartPasskeyRegistrationInteractor } from "@/features/passkey/start-passkey-registration.interactor";
import { FinishPasskeyRegistrationInteractor } from "@/features/passkey/finish-passkey-registration.interactor";
import { RemovePasskeyInteractor } from "@/features/passkey/remove-passkey.interactor";
import { StartPasskeyConfirmationInteractor } from "@/features/passkey/start-passkey-confirmation.interactor";
import { FinishPasskeyConfirmationInteractor } from "@/features/passkey/finish-passkey-confirmation.interactor";
import { PrismaRecordConfirmationRepo } from "@/features/record-confirmation/prisma-record-confirmation.repository";
import { RecordConfirmationService } from "@/features/record-confirmation/record-confirmation.service";
import { GetRecordConfirmationSettingsInteractor } from "@/features/record-confirmation/get-record-confirmation-settings.interactor";
import { AddRecordConfirmationRuleInteractor } from "@/features/record-confirmation/add-record-confirmation-rule.interactor";
import { RemoveRecordConfirmationRuleInteractor } from "@/features/record-confirmation/remove-record-confirmation-rule.interactor";

export const getPasskeyRepo = () => new PrismaPasskeyRepo();
const getPasskeyCeremonyService = () => new PasskeyCeremonyService(env.BASE_URL);
const getRecordConfirmationRepo = (companyId?: string) => new PrismaRecordConfirmationRepo(companyId);

export const getGetPasskeysInteractor = () => new GetPasskeysInteractor(getPasskeyRepo(), getAuthService());
export const getStartPasskeyRegistrationInteractor = () =>
  new StartPasskeyRegistrationInteractor(getPasskeyRepo(), getAuthService(), getPasskeyCeremonyService());
export const getFinishPasskeyRegistrationInteractor = () =>
  new FinishPasskeyRegistrationInteractor(
    getPasskeyRepo(),
    getAuthService(),
    getPasskeyCeremonyService(),
    getEventService(),
  );
export const getRemovePasskeyInteractor = () =>
  new RemovePasskeyInteractor(getPasskeyRepo(), getAuthService(), getEventService());
export const getStartPasskeyConfirmationInteractor = () =>
  new StartPasskeyConfirmationInteractor(getPasskeyRepo(), getAuthService(), getPasskeyCeremonyService());
export const getFinishPasskeyConfirmationInteractor = () =>
  new FinishPasskeyConfirmationInteractor(getPasskeyRepo(), getAuthService(), getPasskeyCeremonyService());

export const getGetRecordConfirmationSettingsInteractor = () =>
  new GetRecordConfirmationSettingsInteractor(getRecordConfirmationRepo(), getRecordRepo(), getRecordAccessPolicy());
export const getAddRecordConfirmationRuleInteractor = () =>
  new AddRecordConfirmationRuleInteractor(
    getRecordConfirmationRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getPasskeyRepo(),
    getAuthService(),
    getEventService(),
  );
export const getRemoveRecordConfirmationRuleInteractor = () =>
  new RemoveRecordConfirmationRuleInteractor(
    getRecordConfirmationRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getPasskeyRepo(),
    getAuthService(),
    getEventService(),
  );

import { PrismaWorkspaceBrandRepo } from "@/features/workspace-brand/prisma-workspace-brand.repository";
import { GetWorkspaceBrandInteractor } from "@/features/workspace-brand/get-workspace-brand.interactor";
import { ReadWorkspaceBrandLogoInteractor } from "@/features/workspace-brand/read-workspace-brand-logo.interactor";
import { SaveWorkspaceBrandInteractor } from "@/features/workspace-brand/save-workspace-brand.interactor";

const getWorkspaceBrandRepo = () => new PrismaWorkspaceBrandRepo();

export const getGetWorkspaceBrandInteractor = () => new GetWorkspaceBrandInteractor(getWorkspaceBrandRepo());
export const getSaveWorkspaceBrandInteractor = () => new SaveWorkspaceBrandInteractor(getWorkspaceBrandRepo());
export const getReadWorkspaceBrandLogoInteractor = () => new ReadWorkspaceBrandLogoInteractor(getWorkspaceBrandRepo());

import { PrismaPublicFormRepo } from "@/features/public-form/prisma-public-form.repository";
import { PublicFormAccess } from "@/features/public-form/public-form-access";
import { PUBLIC_FORM_LIMITS } from "@/features/public-form/public-form.schema";
import { PlanPublicFormQuota } from "@/features/public-form/public-form-quota";
import { PrunePublicFormSubmissionsInteractor } from "@/features/public-form/prune-public-form-submissions.interactor";
import { DisablePublicFormInteractor } from "@/features/public-form/disable-public-form.interactor";
import { GetPublicFormEditorInteractor } from "@/features/public-form/get-public-form-editor.interactor";
import { GetPublicFormInteractor } from "@/features/public-form/get-public-form.interactor";
import { ListPublicFormsInteractor } from "@/features/public-form/list-public-forms.interactor";
import { ReadPublicFormInteractor } from "@/features/public-form/read-public-form.interactor";
import { SubmitPublicFormInteractor } from "@/features/public-form/submit-public-form.interactor";
import { UpsertPublicFormInteractor } from "@/features/public-form/upsert-public-form.interactor";

const getPublicFormRepo = () => new PrismaPublicFormRepo();
const getPublicFormQuota = () => new PlanPublicFormQuota(getPlanLimitsService());
const getPublicFormSettings = () => ({ baseUrl: env.BASE_URL, authSecret: env.BETTER_AUTH_SECRET });

const publicFormAccess = new PublicFormAccess(
  getPublicFormRepo(),
  publicTenant,
  {
    view: new TokenBucketRateLimiter(PUBLIC_FORM_LIMITS.viewBucket.capacity, PUBLIC_FORM_LIMITS.viewBucket.windowMs),
    visitorSubmit: new TokenBucketRateLimiter(
      PUBLIC_FORM_LIMITS.ipBucket.capacity,
      PUBLIC_FORM_LIMITS.ipBucket.windowMs,
    ),
    formSubmit: new TokenBucketRateLimiter(
      PUBLIC_FORM_LIMITS.formBucket.capacity,
      PUBLIC_FORM_LIMITS.formBucket.windowMs,
    ),
  },
  { authSecret: env.BETTER_AUTH_SECRET },
);

export const getReadPublicFormInteractor = () =>
  new ReadPublicFormInteractor(publicFormAccess, getRecordRepo(), getRecordAccessPolicy(), getPublicFormQuota());

export const getSubmitPublicFormInteractor = () =>
  new SubmitPublicFormInteractor(
    publicFormAccess,
    getPublicFormRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getMutateRecordInteractor(),
    getEventService(),
    getPublicFormQuota(),
  );

export const getPrunePublicFormSubmissionsInteractor = () =>
  new PrunePublicFormSubmissionsInteractor(getPublicFormRepo());

export const getListPublicFormsInteractor = () =>
  new ListPublicFormsInteractor(
    getPublicFormRepo(),
    getRecordAccessPolicy(),
    getPublicFormQuota(),
    getPublicFormSettings(),
  );

export const getGetPublicFormInteractor = () =>
  new GetPublicFormInteractor(
    getPublicFormRepo(),
    getRecordAccessPolicy(),
    getPublicFormQuota(),
    getPublicFormSettings(),
  );

export const getUpsertPublicFormInteractor = () =>
  new UpsertPublicFormInteractor(
    getPublicFormRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getPublicFormQuota(),
    getPublicFormSettings(),
  );

export const getDisablePublicFormInteractor = () =>
  new DisablePublicFormInteractor(
    getPublicFormRepo(),
    getRecordAccessPolicy(),
    getPublicFormQuota(),
    getPublicFormSettings(),
  );

export const getGetPublicFormEditorInteractor = () =>
  new GetPublicFormEditorInteractor(
    getPublicFormRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getPublicFormQuota(),
    getPublicFormSettings(),
  );

import { PrismaIncomingWebhookRepo } from "@/features/incoming-webhook/prisma-incoming-webhook.repository";
import { INCOMING_WEBHOOK_LIMITS } from "@/features/incoming-webhook/incoming-webhook.schema";
import { GetIncomingWebhookFieldsInteractor } from "@/features/incoming-webhook/get-incoming-webhook-fields.interactor";
import { GetIncomingWebhooksInteractor } from "@/features/incoming-webhook/get-incoming-webhooks.interactor";
import { IncomingWebhookEngine } from "@/features/incoming-webhook/incoming-webhook-engine";
import { GetIncomingWebhookDeliveriesInteractor } from "@/features/incoming-webhook/get-incoming-webhook-deliveries.interactor";
import { ManageIncomingWebhookInteractor } from "@/features/incoming-webhook/manage-incoming-webhook.interactor";
import { PruneIncomingWebhookDeliveriesInteractor } from "@/features/incoming-webhook/prune-incoming-webhook-deliveries.interactor";
import { ReceiveIncomingWebhookInteractor } from "@/features/incoming-webhook/receive-incoming-webhook.interactor";

const getIncomingWebhookSettings = () => ({ baseUrl: env.BASE_URL, authSecret: env.BETTER_AUTH_SECRET });
const getIncomingWebhookRepo = () =>
  new PrismaIncomingWebhookRepo(getIncomingWebhookSettings(), getRecordAccessPolicy());
const getIncomingWebhookEngine = () =>
  new IncomingWebhookEngine(getRecordRepo(), getQueryRecordsInteractor(), getMutateRecordInteractor());

export const getHandOverPublicEndpointsService = () =>
  new HandOverPublicEndpointsService(getPublicFormRepo(), getIncomingWebhookRepo());

const incomingWebhookLimiters = {
  webhook: new TokenBucketRateLimiter(
    INCOMING_WEBHOOK_LIMITS.webhookBucket.capacity,
    INCOMING_WEBHOOK_LIMITS.webhookBucket.windowMs,
  ),
  visitor: new TokenBucketRateLimiter(
    INCOMING_WEBHOOK_LIMITS.visitorBucket.capacity,
    INCOMING_WEBHOOK_LIMITS.visitorBucket.windowMs,
  ),
};

export const getPruneIncomingWebhookDeliveriesInteractor = () =>
  new PruneIncomingWebhookDeliveriesInteractor(getIncomingWebhookRepo());

export const getGetIncomingWebhookDeliveriesInteractor = () =>
  new GetIncomingWebhookDeliveriesInteractor(getIncomingWebhookRepo(), getRecordAccessPolicy());

export const getGetIncomingWebhooksInteractor = () =>
  new GetIncomingWebhooksInteractor(
    getIncomingWebhookRepo(),
    getDataViewStateRepo(),
    "interactive",
    getQueryParamsPrecheck(),
  );

export const getGetIncomingWebhookFieldsInteractor = () =>
  new GetIncomingWebhookFieldsInteractor(getRecordRepo(), getRecordAccessPolicy());

export const getManageIncomingWebhookInteractor = () =>
  new ManageIncomingWebhookInteractor(
    getIncomingWebhookRepo(),
    getRecordRepo(),
    getRecordAccessPolicy(),
    getIncomingWebhookEngine(),
    getPlanLimitsService(),
    getIncomingWebhookSettings(),
  );

export const getReceiveIncomingWebhookInteractor = () =>
  new ReceiveIncomingWebhookInteractor(
    getIncomingWebhookRepo(),
    getIncomingWebhookRepo(),
    publicTenant,
    getIncomingWebhookEngine(),
    getEventService(),
    getPlanLimitsService(),
    incomingWebhookLimiters,
    { authSecret: env.BETTER_AUTH_SECRET },
  );

import { AdmitAgentJobCredentialInteractor } from "@/features/agent-runners/admit-agent-job-credential.interactor";
import { AgentRunnerAdmission } from "@/features/agent-runners/agent-runner-admission";
import { AgentRunnerAuthenticator } from "@/features/agent-runners/agent-runner-authenticator";
import { AgentRunnerRevocation } from "@/features/agent-runners/agent-runner-revocation";
import { StartAgentJobInteractor } from "@/features/agent-runners/start-agent-job.interactor";
import { AGENT_RUNNER_LIMITS } from "@/features/agent-runners/agent-runner.schema";
import { AppendAgentJobEventsInteractor } from "@/features/agent-runners/append-agent-job-events.interactor";
import { AuthAgentJobCredentials } from "@/features/agent-runners/auth-agent-job-credentials";
import { ClaimAgentJobInteractor } from "@/features/agent-runners/claim-agent-job.interactor";
import { CreateAgentRunnerInteractor } from "@/features/agent-runners/create-agent-runner.interactor";
import { FinishAgentJobInteractor } from "@/features/agent-runners/finish-agent-job.interactor";
import { GetAgentRunnersInteractor } from "@/features/agent-runners/get-agent-runners.interactor";
import { HeartbeatAgentRunnerInteractor } from "@/features/agent-runners/heartbeat-agent-runner.interactor";
import { QueuedAgentJobRunnerRepo } from "@/features/agent-runners/queued-agent-job-runner.repository";
import { NotifyRunnerOfflineInteractor } from "@/features/agent-runners/notify-runner-offline.interactor";
import { PrismaAgentRunnerRepo } from "@/features/agent-runners/prisma-agent-runner.repository";
import { RevokeAgentRunnerInteractor } from "@/features/agent-runners/revoke-agent-runner.interactor";
import { UpdateAgentRunnerInteractor } from "@/features/agent-runners/update-agent-runner.interactor";
import { getTranslator } from "@/i18n/get-translator";

const getAgentRunnerRepo = () => new PrismaAgentRunnerRepo();
const getAgentJobRunnerRepo = () => new QueuedAgentJobRunnerRepo(getAgentJobRepo(), getAgentRunnerRepo());
const getAgentJobCredentials = () =>
  new AuthAgentJobCredentials(getAuthService(), getUserService(), getWorkspacePlanService(), env.BASE_URL);
export const getAgentRunnerRevocation = () =>
  new AgentRunnerRevocation(getAgentRunnerRepo(), getAgentJobRepo(), getAgentJobCredentials());

const agentRunnerLimiters = {
  runner: new TokenBucketRateLimiter(
    AGENT_RUNNER_LIMITS.requestBucket.capacity,
    AGENT_RUNNER_LIMITS.requestBucket.windowMs,
  ),
  visitor: new TokenBucketRateLimiter(
    AGENT_RUNNER_LIMITS.requestBucket.capacity * 4,
    AGENT_RUNNER_LIMITS.requestBucket.windowMs,
  ),
};

const getAgentRunnerAuthenticator = () =>
  new AgentRunnerAuthenticator(getAgentRunnerRepo(), agentRunnerLimiters, getAgentRunnerRevocation());

export const getGetAgentRunnersInteractor = () => new GetAgentRunnersInteractor(getAgentRunnerRepo(), getUserRepo());
export const getCreateAgentRunnerInteractor = () =>
  new CreateAgentRunnerInteractor(getAgentRunnerRepo(), getWorkspacePlanService(), { baseUrl: env.BASE_URL });
export const getRevokeAgentRunnerInteractor = () =>
  new RevokeAgentRunnerInteractor(getAgentRunnerRepo(), getAgentRunnerRevocation());
export const getUpdateAgentRunnerInteractor = () => new UpdateAgentRunnerInteractor(getAgentRunnerRepo());
export const getAgentRunnerAdmission = () => new AgentRunnerAdmission(getAgentRunnerAuthenticator());
export const getStartAgentJobInteractor = () => new StartAgentJobInteractor(getAgentJobRunnerRepo());
export const getAdmitAgentJobCredentialInteractor = () =>
  new AdmitAgentJobCredentialInteractor(getAgentJobRunnerRepo());
export const getHeartbeatAgentRunnerInteractor = () => new HeartbeatAgentRunnerInteractor(getAgentRunnerRepo());
export const getClaimAgentJobInteractor = () =>
  new ClaimAgentJobInteractor(getAgentRunnerRepo(), getAgentJobRunnerRepo(), getAgentJobCredentials());
export const getAppendAgentJobEventsInteractor = () => new AppendAgentJobEventsInteractor(getAgentJobRunnerRepo());
export const getFinishAgentJobInteractor = () =>
  new FinishAgentJobInteractor(getAgentJobRunnerRepo(), getAgentJobCredentials());
export const getNotifyRunnerOfflineInteractor = () =>
  new NotifyRunnerOfflineInteractor(getAgentRunnerRepo(), getNotificationService(), async (locale) => {
    const t = await getTranslator(locale, "Runners.offline");
    return { title: t("title"), body: t("body") };
  });
