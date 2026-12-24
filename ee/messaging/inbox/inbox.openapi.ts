import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import {
  CommonApiResponses,
  NotFoundApiResponse,
  StructuredApiResponses,
} from "@/core/api/structured-interactor-handler";
import { createApiGetResultSchema, GetQueryParamsApiSchema } from "@/core/base/base-get.schema";
import { MessagingThreadSchema } from "@/ee/messaging/messaging.schema";

import { GetMessagingThreadResultSchema } from "./get-messaging-thread.interactor";
import { MoveEmailThreadResultSchema, MoveEmailThreadSchema } from "./move-email-thread.interactor";

const THREAD_ID = "6f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f";

const MoveEmailThreadApiSchema = MoveEmailThreadSchema.omit({ threadId: true }).extend({
  folderId: MoveEmailThreadSchema.shape.folderId.describe(
    "Target folder id from folderContext.folders of the conversation; never a folder name.",
  ),
});

export const getMessagingThreadsOperation: ZodOpenApiOperationObject = {
  operationId: "getMessagingThreads",
  summary: "Get messaging threads",
  description:
    "Retrieves inbox threads with search, sorting, pagination and shared filter syntax. Filters include connectedAccountId, emailFolder (in/notIn), lastMessageDirection (inbound/outbound), lastMessageSentAt (last actual message date) and lastMessageAt (activity including drafts). Use caller-scoped filterableFields.options; folder values encode [account UUID, provider folder ID] as a JSON string and groupKey identifies the account heading. Folder membership matches visible placements. Last direction/date exclude drafts, hidden/deleted messages and system events. Filters combine with AND; lastMessageSentAt inLastDays 7 plus notInLastDays 3 finds messages from three to seven days ago, using the standard start-of-day cutoff.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: GetQueryParamsApiSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The messaging threads were retrieved successfully.",
      content: {
        "application/json": {
          schema: createApiGetResultSchema(MessagingThreadSchema),
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const getMessagingThreadOperation: ZodOpenApiOperationObject = {
  operationId: "getMessagingThread",
  summary: "Get a messaging thread by ID",
  description:
    "Fetches one message thread with its full message list. Returns the thread plus each message's direction, sender, subject, text body, and attachment metadata (HTML bodies and raw attachment urls are omitted).",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: { path: z.object({ id: z.uuid() }) },
  responses: {
    "200": {
      description: "The messaging thread was retrieved successfully.",
      content: {
        "application/json": {
          schema: GetMessagingThreadResultSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const moveEmailThreadOperation: ZodOpenApiOperationObject = {
  operationId: "moveEmailThread",
  summary: "Move an email conversation to a folder",
  description:
    "Moves the eligible emails of one email conversation to a folder of its mailbox at the provider, as the Inbox and the MCP move_email_thread tool do. Take folderId from folderContext.folders of `GET /v1/messaging/threads/{id}`, which can move when folderContext.canMove is true; Sent and Drafts are never targets and their emails stay in place. Pass messageId to move a single email of the conversation. Emails moved outside the synced folders leave the inbox (hiddenFromInbox). movedCount, skippedCount and failedCount report each email; when the provider rate-limits a move part way, rateLimited and retryAfter say when to move the rest. A conversation you cannot see answers 404, an unknown folder or message 404, and a conversation that is not email 400. Requires: Inbox messages Edit and a plan that includes messaging.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: { path: z.object({ id: z.uuid().describe("The email conversation id.") }) },
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: MoveEmailThreadApiSchema,
        example: { folderId: "archive" },
      },
    },
  },
  responses: {
    "200": {
      description: "How many emails were moved.",
      content: {
        "application/json": {
          schema: MoveEmailThreadResultSchema,
          example: {
            threadId: THREAD_ID,
            folderId: "archive",
            folderName: "Archive",
            movedCount: 2,
            skippedCount: 0,
            failedCount: 0,
            hiddenFromInbox: true,
            rateLimited: false,
          },
        },
      },
    },
    ...StructuredApiResponses,
  },
};
