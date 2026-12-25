import { RecordWidgetSourceSchema } from "@/features/widget/record-widget-source.schema";
import { RecordDisplayFieldSchema } from "@/features/records/record-display-field.schema";
import { createDocument } from "zod-openapi";

import {
  CalculationExpressionShapeSchema,
  RecordAddressPartsInputSchema,
  RecordAddressSchema,
} from "@/features/records/record-model.schema";
import { CalculationExpressionInputSchema } from "@/features/records/configuration.schema";

import { StructuredErrorResponseSchema } from "@/core/api/structured-interactor-handler";
import {
  getCalendarByIdOperation,
  getCalendarEventByIdOperation,
  getCalendarEventsOperation,
  getCalendarsOperation,
} from "@/ee/calendar/calendar.openapi";
import {
  connectedAccountSettingsApiPaths,
  createConnectLinkOperation,
  getConnectedAccountsOperation,
} from "@/ee/messaging/connect/connected-accounts.openapi";
import { GetMessagingThreadResultSchema } from "@/ee/messaging/inbox/get-messaging-thread.interactor";
import {
  getMessagingThreadOperation,
  getMessagingThreadsOperation,
  moveEmailThreadOperation,
} from "@/ee/messaging/inbox/inbox.openapi";
import { updateMessagingThreadStateOperation } from "@/ee/messaging/thread-state/thread-state.openapi";
import { ConnectedAccountDtoSchema, MessagingThreadSchema } from "@/ee/messaging/messaging.schema";
import {
  discardDraftOperation,
  saveDraftOperation,
  saveNewThreadDraftOperation,
  sendChatMessageOperation,
  sendEmailOperation,
  startChatOperation,
} from "@/ee/messaging/outbound/outbound.openapi";
import { SendChatMessageSchema } from "@/ee/messaging/outbound/send-chat-message.interactor";
import { SendEmailSchema } from "@/ee/messaging/outbound/send-email.interactor";
import { StartChatInputSchema } from "@/ee/messaging/outbound/start-chat.interactor";
import {
  acceptRelationRequestOperation,
  cancelRelationRequestOperation,
  createRelationRequestOperation,
  getSocialPostEngagementOperation,
  getSocialPostsOperation,
  getSocialProfileOperation,
  listRelationRequestsOperation,
} from "@/ee/messaging/posts/social-posts.openapi";
import {
  linkedinBrowseSalesListOperation,
  linkedinListSalesListsOperation,
  linkedinListSalesSearchParametersOperation,
  linkedinSaveToSalesListOperation,
  linkedinSearchSalesCompaniesOperation,
  linkedinSearchSalesNavigatorOperation,
  linkedinSearchSalesPeopleOperation,
} from "@/ee/messaging/sales-navigator/sales-navigator.openapi";
import {
  webhookMessagingCalendarChangedOperation,
  WebhookMessagingCalendarChangedSchema,
  webhookMessagingCalendarEventChangedOperation,
  WebhookMessagingCalendarEventChangedSchema,
  webhookMessagingChatDeletedOperation,
  WebhookMessagingChatDeletedSchema,
  webhookMessagingChatUpdatedOperation,
  WebhookMessagingChatUpdatedSchema,
  webhookMessagingEmailDeletedOperation,
  WebhookMessagingEmailDeletedSchema,
  webhookMessagingEmailReceivedOperation,
  WebhookMessagingEmailReceivedSchema,
  webhookMessagingMessageDeletedOperation,
  WebhookMessagingMessageDeletedSchema,
  webhookMessagingMessageReactionOperation,
  WebhookMessagingMessageReactionSchema,
  webhookMessagingMessageReceivedOperation,
  WebhookMessagingMessageReceivedSchema,
  webhookMessagingMessageUpdatedOperation,
  WebhookMessagingMessageUpdatedSchema,
  webhookMessagingRelationCreatedOperation,
  WebhookMessagingRelationCreatedSchema,
} from "@/ee/messaging/webhooks/messaging-webhooks.openapi";
import { recordWebhookOperations } from "@/features/records/record-webhooks.openapi";
import { recordApiPaths } from "@/features/records/records.openapi";
import { threadRecordApiPaths } from "@/ee/messaging/thread-records/thread-records.openapi";
import {
  getUserDetailsOperation,
  getUsersOperation,
  memberApiPaths,
  updateUserProfileOperation,
} from "@/features/user/user.openapi";
import { MemberDtoSchema, UserDtoSchema } from "@/features/user/user.schema";
import { wikiApiPaths } from "@/features/wiki/wiki.openapi";
import {
  createWebhookOperation,
  deleteWebhookOperation,
  getWebhookOperation,
  listWebhookDeliveriesOperation,
  listWebhooksOperation,
  listWorkspaceWebhookDeliveriesOperation,
  resendWebhookDeliveryOperation,
  updateWebhookOperation,
} from "@/features/webhook/webhook.openapi";
import { routineApiPaths } from "@/ee/routines/routines.openapi";
import {
  automationRuleApiPaths,
  WebhookAutomationRuleFiredSchema,
  webhookAutomationRuleFiredOperation,
} from "@/features/automation-rules/automation-rules.openapi";
import {
  WebhookBookingChangedSchema,
  WebhookFormSubmittedSchema,
  WebhookWebhookReceivedSchema,
  webhookBookingChangedOperation,
  webhookFormSubmittedOperation,
  webhookWebhookReceivedOperation,
} from "@/features/event/external-trigger-events.openapi";
import { RoutineDtoSchema } from "@/ee/routines/routine.schema";
import { WebhookPublicDtoSchema } from "@/features/webhook/webhook.schema";

import { recordModelApiPaths } from "@/features/records/record-model.openapi";
import { dataViewApiPaths } from "@/features/data-view/data-view.openapi";
import { widgetApiPaths } from "@/features/widget/widget.openapi";
import { trashApiPaths } from "@/features/trash/trash.openapi";
import { addressApiPaths } from "@/features/addresses/addresses.openapi";
import { recordFileApiPaths } from "@/features/record-files/record-files.openapi";
import { publicFormApiPaths } from "@/features/public-form/public-form.openapi";
import { incomingWebhookApiPaths } from "@/features/incoming-webhook/incoming-webhook.openapi";
import { agentRunnerApiPaths } from "@/features/agent-runners/agent-runner.openapi";

export function generateOpenApiSpec() {
  const document = createDocument({
    openapi: "3.1.0",
    info: {
      title: "Customermates API",
      description: "API for Customermates application",
      version: "1.0.0",
    },
    servers: [
      {
        url: "/api",
        description: "API Server",
      },
    ],
    paths: {
      ...threadRecordApiPaths,
      ...recordApiPaths,
      ...wikiApiPaths,
      ...memberApiPaths,
      ...recordModelApiPaths,
      ...dataViewApiPaths,
      ...widgetApiPaths,
      ...trashApiPaths,
      ...addressApiPaths,
      ...recordFileApiPaths,
      ...publicFormApiPaths,
      ...incomingWebhookApiPaths,
      ...agentRunnerApiPaths,
      ...connectedAccountSettingsApiPaths,
      "/v1/users/search": {
        post: getUsersOperation,
      },
      "/v1/users/me": {
        get: getUserDetailsOperation,
        patch: updateUserProfileOperation,
      },
      ...routineApiPaths,
      ...automationRuleApiPaths,
      "/v1/webhooks": {
        get: listWebhooksOperation,
        post: createWebhookOperation,
      },
      "/v1/webhooks/deliveries": {
        get: listWorkspaceWebhookDeliveriesOperation,
      },
      "/v1/webhooks/{id}": {
        get: getWebhookOperation,
        patch: updateWebhookOperation,
        delete: deleteWebhookOperation,
      },
      "/v1/webhooks/{id}/deliveries": {
        get: listWebhookDeliveriesOperation,
      },
      "/v1/webhooks/{id}/deliveries/{deliveryId}/resend": {
        post: resendWebhookDeliveryOperation,
      },
      "/v1/messaging/connected-accounts": {
        get: getConnectedAccountsOperation,
      },
      "/v1/messaging/connected-accounts/connect-link": {
        post: createConnectLinkOperation,
      },
      "/v1/messaging/threads/search": {
        post: getMessagingThreadsOperation,
      },
      "/v1/messaging/threads/{id}": {
        get: getMessagingThreadOperation,
      },
      "/v1/messaging/threads/{id}/messages": {
        post: sendChatMessageOperation,
      },
      "/v1/messaging/threads/{id}/state": {
        post: updateMessagingThreadStateOperation,
      },
      "/v1/messaging/threads/{id}/move": {
        post: moveEmailThreadOperation,
      },
      "/v1/messaging/calendars/search": {
        post: getCalendarsOperation,
      },
      "/v1/messaging/calendars/{id}": {
        get: getCalendarByIdOperation,
      },
      "/v1/messaging/calendar-events/search": {
        post: getCalendarEventsOperation,
      },
      "/v1/messaging/calendar-events/{id}": {
        get: getCalendarEventByIdOperation,
      },
      "/v1/messaging/send-email": {
        post: sendEmailOperation,
      },
      "/v1/messaging/start-chat": {
        post: startChatOperation,
      },
      "/v1/messaging/threads/{id}/drafts": {
        post: saveDraftOperation,
      },
      "/v1/messaging/drafts": {
        post: saveNewThreadDraftOperation,
      },
      "/v1/messaging/drafts/{id}": {
        delete: discardDraftOperation,
      },
      "/v1/messaging/social-posts/search": {
        post: getSocialPostsOperation,
      },
      "/v1/messaging/social-post-engagement/search": {
        post: getSocialPostEngagementOperation,
      },
      "/v1/messaging/social-profiles/search": {
        post: getSocialProfileOperation,
      },
      "/v1/messaging/sales-navigator/search": {
        post: linkedinSearchSalesNavigatorOperation,
      },
      "/v1/messaging/sales-navigator/search/people": {
        post: linkedinSearchSalesPeopleOperation,
      },
      "/v1/messaging/sales-navigator/search/companies": {
        post: linkedinSearchSalesCompaniesOperation,
      },
      "/v1/messaging/sales-navigator/search/parameters": {
        post: linkedinListSalesSearchParametersOperation,
      },
      "/v1/messaging/sales-navigator/lists/search": {
        post: linkedinListSalesListsOperation,
      },
      "/v1/messaging/sales-navigator/lists/browse": {
        post: linkedinBrowseSalesListOperation,
      },
      "/v1/messaging/sales-navigator/lists/save": {
        post: linkedinSaveToSalesListOperation,
      },
      "/v1/messaging/social-relations/search": {
        post: listRelationRequestsOperation,
      },
      "/v1/messaging/social-relations/invite": {
        post: createRelationRequestOperation,
      },
      "/v1/messaging/social-relations/accept": {
        post: acceptRelationRequestOperation,
      },
      "/v1/messaging/social-relations/cancel": {
        post: cancelRelationRequestOperation,
      },
    },
    webhooks: {
      ...recordWebhookOperations,
      messagingMessageReceived: {
        post: webhookMessagingMessageReceivedOperation,
      },
      messagingMessageUpdated: {
        post: webhookMessagingMessageUpdatedOperation,
      },
      messagingMessageDeleted: {
        post: webhookMessagingMessageDeletedOperation,
      },
      messagingMessageReaction: {
        post: webhookMessagingMessageReactionOperation,
      },
      messagingEmailReceived: {
        post: webhookMessagingEmailReceivedOperation,
      },
      messagingEmailDeleted: {
        post: webhookMessagingEmailDeletedOperation,
      },
      messagingChatUpdated: {
        post: webhookMessagingChatUpdatedOperation,
      },
      messagingChatDeleted: {
        post: webhookMessagingChatDeletedOperation,
      },
      messagingCalendarChanged: {
        post: webhookMessagingCalendarChangedOperation,
      },
      messagingCalendarEventChanged: {
        post: webhookMessagingCalendarEventChangedOperation,
      },
      messagingRelationCreated: {
        post: webhookMessagingRelationCreatedOperation,
      },
      formSubmitted: {
        post: webhookFormSubmittedOperation,
      },
      webhookReceived: {
        post: webhookWebhookReceivedOperation,
      },
      bookingChanged: {
        post: webhookBookingChangedOperation,
      },
      automationRuleFired: {
        post: webhookAutomationRuleFiredOperation,
      },
    },
    components: {
      schemas: {
        CalculationExpression: CalculationExpressionShapeSchema,
        CalculationExpressionInput: CalculationExpressionInputSchema,
        RecordAddress: RecordAddressSchema,
        RecordAddressPartsInput: RecordAddressPartsInputSchema,
        RecordSource: RecordWidgetSourceSchema,
        RecordDisplayField: RecordDisplayFieldSchema,
        StructuredErrorResponseSchema,
        WebhookMessagingMessageReceivedSchema,
        WebhookMessagingMessageUpdatedSchema,
        WebhookMessagingMessageDeletedSchema,
        WebhookMessagingMessageReactionSchema,
        WebhookMessagingEmailReceivedSchema,
        WebhookMessagingEmailDeletedSchema,
        WebhookMessagingChatUpdatedSchema,
        WebhookMessagingChatDeletedSchema,
        WebhookMessagingCalendarChangedSchema,
        WebhookMessagingCalendarEventChangedSchema,
        WebhookMessagingRelationCreatedSchema,
        WebhookFormSubmittedSchema,
        WebhookWebhookReceivedSchema,
        WebhookBookingChangedSchema,
        WebhookAutomationRuleFiredSchema,
        UserDtoSchema,
        MemberDtoSchema,
        RoutineDtoSchema,
        WebhookPublicDtoSchema,
        ConnectedAccountDtoSchema,
        MessagingThreadSchema,
        GetMessagingThreadResultSchema,
        SendChatMessageSchema,
        SendEmailSchema,
        StartChatInputSchema,
      },
      securitySchemes: {
        apiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "x-api-key",
          description:
            "API key authentication. Create an API key in your user profile and include it in the x-api-key header.",
        },
        runnerTokenAuth: {
          type: "http",
          scheme: "bearer",
          description:
            "Runner token authentication. Add a runner under Settings, Agents, copy its token once and send it as `Authorization: Bearer cmr_...`. It only reaches the /v1/runner endpoints.",
        },
        fileLinkToken: {
          type: "apiKey",
          in: "query",
          name: "token",
          description:
            "Signed token of one file, part of an upload URL or a downloadUrl. It acts for the person who requested it for 15 minutes.",
        },
      },
    },
  });

  return document;
}
