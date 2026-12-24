import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import { CommonApiResponses, StructuredApiResponses } from "@/core/api/structured-interactor-handler";
import { ConnectedAccountAppDtoSchema, ConnectedAccountDtoSchema } from "@/ee/messaging/messaging.schema";

import { CreateAuthLinkSchema } from "./create-auth-link.interactor";
import { ConnectedAccountDisconnectedSchema } from "./delete-connected-account.interactor";
import { ConnectedAccountResyncStartedSchema } from "./resync-connected-account.interactor";
import { SetConnectedAccountSignatureFieldsSchema } from "./set-connected-account-signature.interactor";
import { SetConnectedAccountVisibilitySchema } from "./set-connected-account-visibility.interactor";
import { SetSelectedFoldersSchema } from "./set-selected-folders.interactor";

const ConnectLinkRequestSchema = CreateAuthLinkSchema.omit({
  returnTo: true,
}).extend({
  channel: CreateAuthLinkSchema.shape.channel.describe(
    "The channel to connect: google (Gmail), outlook, imap (any other email via IMAP and SMTP), whatsapp, linkedin (Classic), linkedin_sales_navigator, linkedin_recruiter, instagram, telegram or facebook (Messenger, with the Facebook Pages the account administers).",
  ),
});

const ConnectLinkSchema = z.object({
  url: z.string().describe("Single-use link to open in a browser; it expires after 30 minutes."),
});

const AccountPath = { path: z.object({ id: z.uuid() }) };
const OWNER_ONLY = "Only the account owner can change it; another member's account answers 404.";

function accountSettingOperation(
  operationId: string,
  summary: string,
  description: string,
  schema: z.ZodType,
): ZodOpenApiOperationObject {
  return {
    operationId,
    summary,
    description: `${description} ${OWNER_ONLY} Returns the saved account. Requires: Inbox messages Edit.`,
    tags: ["messaging"],
    security: [{ apiKeyAuth: [] }],
    requestParams: AccountPath,
    requestBody: { required: true, content: { "application/json": { schema } } },
    responses: {
      "200": {
        description: "The saved connected account.",
        content: { "application/json": { schema: ConnectedAccountAppDtoSchema } },
      },
      ...StructuredApiResponses,
    },
  };
}

export const getConnectedAccountsOperation: ZodOpenApiOperationObject = {
  operationId: "getConnectedAccounts",
  summary: "List own connected accounts",
  description: "Lists the messaging accounts connected to the workspace and visible to the authenticated user.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  responses: {
    "200": {
      description: "The connected accounts were retrieved successfully.",
      content: {
        "application/json": {
          schema: z.array(ConnectedAccountDtoSchema),
        },
      },
    },
    ...CommonApiResponses,
  },
};

export const createConnectLinkOperation: ZodOpenApiOperationObject = {
  operationId: "createConnectLink",
  summary: "Create a link to connect a messaging channel",
  description:
    "Creates a secure link that connects a messaging channel to the inbox of the key's owner, as Connect on the Channels & calendars settings page and the MCP connect_messaging_account tool do. The connection cannot be completed over the API: open the url in a browser and finish there, by scanning the QR code for WhatsApp or signing in for email and LinkedIn; the new account then appears in GET /v1/messaging/connected-accounts. The link works once and expires after 30 minutes. Each member gets a number of connected accounts from the plan: Pro 1, Business 3, Enterprise unlimited, Starter none. Without a free slot or without a plan that includes messaging the request answers 400. Requires: Inbox messages Create and a plan that includes messaging.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: ConnectLinkRequestSchema,
        example: { channel: "google" },
      },
    },
  },
  responses: {
    "200": {
      description: "The connect link.",
      content: {
        "application/json": {
          schema: ConnectLinkSchema,
          example: { url: "https://account.example.com/connect/2f6c1b7e" },
        },
      },
    },
    ...StructuredApiResponses,
  },
};

export const connectedAccountSettingsApiPaths = {
  "/v1/messaging/connected-accounts/{id}": {
    delete: {
      operationId: "disconnectConnectedAccount",
      summary: "Disconnect a connected account",
      description: `Disconnects one of your connected accounts: it is removed from the workspace and from the messaging provider, and its synced conversations disappear. If the provider cannot be reached, the workspace removal still completes and a daily cleanup removes the provider account later. This cannot be undone; connecting the account again starts a new sync. ${OWNER_ONLY} Requires: Inbox messages Delete.`,
      tags: ["messaging"],
      security: [{ apiKeyAuth: [] }],
      requestParams: AccountPath,
      responses: {
        "200": {
          description: "The account was disconnected.",
          content: {
            "application/json": { schema: ConnectedAccountDisconnectedSchema },
          },
        },
        ...StructuredApiResponses,
      },
    },
  },
  "/v1/messaging/connected-accounts/{id}/folders": {
    post: accountSettingOperation(
      "setConnectedAccountFolders",
      "Choose the synced email folders",
      "Replaces the set of email folders that sync, as the account's Folders tab does. Pass folder ids from GET /v1/messaging/connected-accounts; unknown ids are ignored, and newly enabled folders sync in the background.",
      SetSelectedFoldersSchema.omit({ id: true }),
    ),
  },
  "/v1/messaging/connected-accounts/{id}/signature": {
    post: accountSettingOperation(
      "setConnectedAccountSignature",
      "Set the email signature and appearance",
      "Saves the signature text (Markdown, up to 2,000 characters, empty to clear), the complete email settings (appearance and signature layout), or both, as the account's Email tab does. An omitted field keeps its stored value; send at least one.",
      SetConnectedAccountSignatureFieldsSchema,
    ),
  },
  "/v1/messaging/connected-accounts/{id}/sharing": {
    post: accountSettingOperation(
      "setConnectedAccountSharing",
      "Share or unshare a connected account",
      "shared true shows every conversation of the account to all members who can read the Inbox; false makes it private again. Needs a plan with shared accounts (Business or Enterprise).",
      SetConnectedAccountVisibilitySchema.omit({ id: true }),
    ),
  },
  "/v1/messaging/connected-accounts/{id}/resync": {
    post: {
      operationId: "resyncConnectedAccount",
      summary: "Resync a connected account",
      description: `Fetches the account's history again in the background. Send an empty JSON object. ${OWNER_ONLY} Requires: Inbox messages Edit.`,
      tags: ["messaging"],
      security: [{ apiKeyAuth: [] }],
      requestParams: AccountPath,
      requestBody: {
        required: true,
        content: { "application/json": { schema: z.object({}).strict(), examples: { default: { value: {} } } } },
      },
      responses: {
        "200": {
          description: "The resync started.",
          content: {
            "application/json": { schema: ConnectedAccountResyncStartedSchema },
          },
        },
        ...StructuredApiResponses,
      },
    },
  },
} satisfies Record<string, Record<string, ZodOpenApiOperationObject>>;
