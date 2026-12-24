import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import { EventEnvelopeSchema } from "@/features/event/event-envelope";
import { MessagingProvider } from "@/generated/prisma";

const MessagePayloadSchema = z.object({
  connectedAccountId: z.uuid(),
  provider: z.enum(MessagingProvider),
  providerMessageId: z.string(),
  threadId: z.uuid(),
});

const ChatPayloadSchema = z.object({
  connectedAccountId: z.uuid(),
  provider: z.enum(MessagingProvider),
  providerThreadId: z.string(),
  threadId: z.string(),
});

const CalendarPayloadSchema = z.object({
  connectedAccountId: z.uuid(),
  providerCalendarId: z.string(),
});

const CalendarEventPayloadSchema = z.object({
  connectedAccountId: z.uuid(),
  providerCalendarId: z.string(),
  providerEventId: z.string(),
});

const RelationPayloadSchema = z.object({
  connectedAccountId: z.uuid(),
  provider: z.enum(MessagingProvider),
  providerUserId: z.string(),
});

export const WebhookMessagingMessageReceivedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.message.received"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingMessageReceivedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingMessageReceived",
  summary: "Message Received",
  description: "Sent when a new chat message is ingested on a connected account.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingMessageReceivedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingMessageUpdatedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.message.updated"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingMessageUpdatedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingMessageUpdated",
  summary: "Message Updated",
  description: "Sent when the provider reports an edit of an ingested message.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingMessageUpdatedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingMessageDeletedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.message.deleted"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingMessageDeletedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingMessageDeleted",
  summary: "Message Deleted",
  description: "Sent when the provider reports a message deletion.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingMessageDeletedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingMessageReactionSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.message.reaction"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingMessageReactionOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingMessageReaction",
  summary: "Message Reaction",
  description: "Sent when a reaction is added to a message.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingMessageReactionSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingEmailReceivedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.email.received"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingEmailReceivedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingEmailReceived",
  summary: "Email Received",
  description: "Sent when a new email is ingested on a connected email account.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingEmailReceivedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingEmailDeletedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.email.deleted"),
  actorId: z.null(),
  data: MessagePayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingEmailDeletedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingEmailDeleted",
  summary: "Email Deleted",
  description: "Sent when the provider reports an email deletion.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingEmailDeletedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingChatUpdatedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.chat.updated"),
  actorId: z.null(),
  data: ChatPayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingChatUpdatedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingChatUpdated",
  summary: "Chat Updated",
  description: "Sent when a chat thread's provider attributes change (name, description or type).",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingChatUpdatedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingChatDeletedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.chat.deleted"),
  actorId: z.null(),
  data: ChatPayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingChatDeletedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingChatDeleted",
  summary: "Chat Deleted",
  description: "Sent when the provider reports a chat thread deletion.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingChatDeletedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingCalendarChangedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.calendar.changed"),
  actorId: z.null(),
  data: CalendarPayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingCalendarChangedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingCalendarChanged",
  summary: "Calendar Changed",
  description: "Sent when a calendar on a connected account is created, updated, or deleted.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingCalendarChangedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingCalendarEventChangedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.calendar_event.changed"),
  actorId: z.null(),
  data: CalendarEventPayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingCalendarEventChangedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingCalendarEventChanged",
  summary: "Calendar Event Changed",
  description: "Sent when a calendar event on a connected account is created, updated, or deleted.",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingCalendarEventChangedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};

export const WebhookMessagingRelationCreatedSchema = EventEnvelopeSchema.extend({
  event: z.literal("messaging.relation.created"),
  actorId: z.null(),
  data: RelationPayloadSchema.extend({ entityId: z.uuid() }),
});

export const webhookMessagingRelationCreatedOperation: ZodOpenApiOperationObject = {
  operationId: "webhookMessagingRelationCreated",
  summary: "Relation Created",
  description: "Sent when the provider reports a new connection (e.g. an accepted LinkedIn invitation).",
  tags: ["webhooks"],
  requestBody: {
    content: {
      "application/json": {
        schema: WebhookMessagingRelationCreatedSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Webhook received successfully",
    },
  },
};
