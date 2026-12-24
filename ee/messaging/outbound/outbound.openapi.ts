import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import {
  CommonApiResponses,
  ConflictApiResponse,
  MessagingProviderApiResponses,
  NotFoundApiResponse,
} from "@/core/api/structured-interactor-handler";
import { DraftRevisionSchema } from "@/ee/messaging/draft-thread";
import { MessagingMessageDtoSchema } from "@/ee/messaging/inbox/inbox.schema";

import { SaveNewThreadDraftSchema, SaveReplyDraftBodySchema } from "./save-draft.interactor";
import { BaseSendChatMessageSchema } from "./send-chat-message.interactor";
import { SendEmailSchema } from "./send-email.interactor";
import { SentMessageReceiptSchema, SentMessageSchema } from "./sent-message.schema";
import { StartChatInputSchema } from "./start-chat.interactor";

export const sendChatMessageOperation: ZodOpenApiOperationObject = {
  operationId: "sendChatMessage",
  summary: "Send a chat message",
  description:
    "Sends a real message into an existing chat thread (LinkedIn, WhatsApp, etc.). This delivers a real message as a side effect. When delivering a saved draft, pass both draftMessageId and its opaque draftRevision so a newer edit cannot be consumed. The id may also be a conversation that exists only as a saved draft; the chat is then started with the draft's recipients. Each draft revision is sent at most once: repeating the request returns the first result with repeated true and sends nothing. A draft that cannot be sent answers 409 conflict, sends nothing and names the reason in customCode: draftChanged when the draft was saved again after this draftRevision; draftTargetMismatch when the draft belongs to another conversation or account; draftSendInProgress while an earlier send of this draft is still running, which counts as draftSendOutcomeUnknown after five minutes; draftSendOutcomeUnknown when an earlier send could not be confirmed and may have been delivered, so the draft is sent again only after an edit changes its content; draftAlreadySent when this draft was already sent and the request carries other content or another draftRevision. An unknown thread answers 404 not_found, and a draft that no longer exists and was never sent answers 404 with customCode draftMessageNotFound.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: { path: z.object({ id: z.uuid() }) },
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: BaseSendChatMessageSchema.omit({ threadId: true }),
      },
    },
  },
  responses: {
    "201": {
      description:
        "The provider accepted the message and it is recorded. Returns the recorded message; repeated is true when an earlier send of this draft revision is answered.",
      content: {
        "application/json": {
          schema: SentMessageSchema,
        },
      },
    },
    "202": {
      description:
        "The provider accepted the message, but it is not recorded yet. threadId is the chat when known. Also answered for a repeat while the message is still not recorded (repeated true).",
      content: {
        "application/json": {
          schema: SentMessageReceiptSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const sendEmailOperation: ZodOpenApiOperationObject = {
  operationId: "sendEmail",
  summary: "Send an email",
  description:
    "Sends a real email (or reply) from a connected email account. Provide either threadId (reply; takes precedence if both are given) or connectedAccountId (new email). At least one recipient is required across to, cc and bcc; use to: [] for Cc-only or Bcc-only email. cc and bcc are plain email strings, unlike `to` which uses the `{ identifier }` object form. Never promote hidden Bcc recipients into To or Cc. The connected account's enabled signature is appended automatically, and its email appearance is applied to plain-text and Markdown bodies. Explicit HTML remains caller-controlled. Set bodyFormat when the body is explicitly plain text, Markdown, or HTML. When delivering a saved draft, pass both draftMessageId and its opaque draftRevision so a newer edit cannot be consumed. threadId may also be the id of a conversation that exists only as a saved draft; it then sends that draft like connectedAccountId does. Each draft revision is sent at most once: repeating the request returns the first result with repeated true and sends nothing. A draft that cannot be sent answers 409 conflict, sends nothing and names the reason in customCode: draftChanged when the draft was saved again after this draftRevision; draftRecipientsChanged when To differs from the saved draft or a saved Bcc recipient was moved into To or Cc; draftTargetMismatch when the draft belongs to another conversation or account; draftSendInProgress while an earlier send of this draft is still running, which counts as draftSendOutcomeUnknown after five minutes; draftSendOutcomeUnknown when an earlier send could not be confirmed and may have been delivered, so the draft is sent again only after an edit changes its content, and once the sent copy of that send syncs from the mailbox the draft counts as sent; draftAlreadySent when this draft was already sent and the request carries other content or another draftRevision. A draft that no longer exists and was never sent answers 404 not_found with customCode draftMessageNotFound.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: SendEmailSchema,
      },
    },
  },
  responses: {
    "200": {
      description:
        "The provider accepted the email and its sent copy is recorded. Returns the recorded message, including its thread id; repeated is true when an earlier send of this draft revision is answered.",
      content: {
        "application/json": {
          schema: SentMessageSchema,
        },
      },
    },
    "202": {
      description:
        "The provider accepted the email, but its sent copy is not recorded yet; it appears in the inbox once the mailbox syncs it. Also answered for a repeat while that copy is still missing (repeated true).",
      content: {
        "application/json": {
          schema: SentMessageReceiptSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const startChatOperation: ZodOpenApiOperationObject = {
  operationId: "startChat",
  summary: "Start a chat",
  description:
    "Starts a new chat thread (LinkedIn, WhatsApp, etc.) with one or more attendees from a connected account and sends the first message. This delivers a real message as a side effect. When delivering a saved draft, pass both draftMessageId and its opaque draftRevision so a newer edit cannot be consumed. Each draft revision is sent at most once: repeating the request returns the first result with repeated true and sends nothing. A draft that cannot be sent answers 409 conflict, sends nothing and names the reason in customCode: draftChanged when the draft was saved again after this draftRevision; draftRecipientsChanged when attendeeIdentifiers differ from the saved draft's recipients; draftTargetMismatch when the draft belongs to another conversation or account; draftSendInProgress while an earlier send of this draft is still running, which counts as draftSendOutcomeUnknown after five minutes; draftSendOutcomeUnknown when an earlier send could not be confirmed and may have been delivered, so the draft is sent again only after an edit changes its content; draftAlreadySent when this draft was already sent and the request carries other content or another draftRevision. A draft that no longer exists and was never sent answers 404 not_found with customCode draftMessageNotFound.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: StartChatInputSchema,
      },
    },
  },
  responses: {
    "201": {
      description:
        "The chat was started, the provider accepted the first message and it is recorded. Returns the app thread and message ids of the started chat; repeated is true when an earlier send of this draft revision is answered.",
      content: {
        "application/json": {
          schema: SentMessageReceiptSchema,
        },
      },
    },
    "202": {
      description:
        "The provider accepted the first message, but the started chat is not recorded yet, so threadId and messageId are null. Also answered for a repeat while the chat is still not recorded (repeated true).",
      content: {
        "application/json": {
          schema: SentMessageReceiptSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const saveDraftOperation: ZodOpenApiOperationObject = {
  operationId: "saveDraft",
  summary: "Save a message draft",
  description:
    "Saves or updates the draft reply on a thread for the current user to review and send from the inbox. Local only; nothing is delivered. subject, cc, and bcc apply to email threads. An explicit recipients array overrides To; use [] for Cc-only or Bcc-only email. Omit recipients to retain the thread-derived primary recipients. There is one draft per thread; saving again replaces it. While that draft is being sent, saving answers 409 with customCode draftSendInProgress and changes nothing.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: {
    path: z.object({ id: z.uuid().describe("The thread id the draft belongs to") }),
  },
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: SaveReplyDraftBodySchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The draft was saved.",
      content: {
        "application/json": {
          schema: MessagingMessageDtoSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...ConflictApiResponse,
  },
};

export const saveNewThreadDraftOperation: ZodOpenApiOperationObject = {
  operationId: "saveNewThreadDraft",
  summary: "Save a draft for a new conversation",
  description:
    "Saves a draft for a conversation that does not exist yet, so it can be reviewed and sent from the inbox. Provide connectedAccountId and recipients; a local draft thread is created and appears in the inbox with the draft filter. Local only; nothing is delivered, and the provider conversation is created when the draft is sent. subject, cc, and bcc apply to email accounts. Email needs at least one recipient across recipients, cc and bcc; use recipients: [] for Cc-only or Bcc-only email. Hidden Bcc recipients are never public thread participants. Every call creates a new draft conversation, also for recipients that already have one; to change a saved draft, save it again on its returned thread with `POST /v1/messaging/threads/{id}/drafts`.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: SaveNewThreadDraftSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The draft was saved.",
      content: {
        "application/json": {
          schema: MessagingMessageDtoSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const discardDraftOperation: ZodOpenApiOperationObject = {
  operationId: "discardDraft",
  summary: "Discard a message draft",
  description:
    "Deletes exactly the saved draft revision identified by id and draftRevision. A newer edit is never discarded; sent messages are unaffected. An id that holds no draft visible to the key (already discarded or sent, or not a draft) is a safe no-op that returns `threadId: null`. A draftRevision that no longer matches the saved draft answers 409 with customCode draftChanged, and a draft that is being sent answers 409 with customCode draftSendInProgress; both delete nothing.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: {
    path: z.object({ id: z.uuid().describe("The draft message id to discard") }),
    query: z.object({ draftRevision: DraftRevisionSchema }),
  },
  responses: {
    "200": {
      description:
        "The draft was discarded and `threadId` is its thread, or `threadId: null` when no draft with this id exists and nothing was deleted.",
      content: {
        "application/json": {
          schema: z.object({ threadId: z.string().nullable() }),
        },
      },
    },
    ...CommonApiResponses,
    ...ConflictApiResponse,
  },
};
