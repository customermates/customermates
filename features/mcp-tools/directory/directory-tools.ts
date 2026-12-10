import { z } from "zod";

import type { McpTool, McpToolResult } from "../mcp-tool";
import type { SendEmailData } from "@/ee/messaging/outbound/send-email.interactor";

import {
  getGetMessagingThreadInteractor,
  getGetMyConnectedAccountsInteractor,
  getGetWebhookByIdInteractor,
  getResolveRecordIdentitiesInteractor,
} from "@/core/di";
import { isDraftThreadId } from "@/ee/messaging/provider";

import { connectMessagingAccountTool, sendEmailTool } from "../messaging.mcp-tools";
import { manageConnectedAccountsTool } from "../connected-account.mcp-tools";
import { manageWebhooksTool } from "../webhook.mcp-tools";
import {
  manageDataViewsTool,
  ManageDataViewsToolObjectSchema,
  refineManageDataViewsInput,
} from "../data-view.mcp-tools";
import { mcpMessageFailure } from "../utils";
import { DIRECTORY_EMAIL_RECIPIENT_LIMIT } from "../server-instructions";
import { CONFIRMATION_TOKEN_ARGUMENT, ConfirmationTokenSchema, withConfirmation } from "./confirmed-tool";

export const DIRECTORY_EMAIL_RECIPIENT_CAP = DIRECTORY_EMAIL_RECIPIENT_LIMIT;

export const DIRECTORY_CONNECT_CHANNELS = ["google", "outlook", "imap"] as const;

const THREAD_PARTICIPANT_PAGE_SIZE = 100;

function normalized(address: string): string {
  return address.trim().toLowerCase();
}

export function emailRecipientAddresses(input: Pick<SendEmailData, "to" | "cc" | "bcc">): string[] {
  const all = [...input.to.map((recipient) => recipient.identifier), ...(input.cc ?? []), ...(input.bcc ?? [])].map(
    normalized,
  );
  return [...new Set(all.filter(Boolean))];
}

async function threadParticipantAddresses(threadId: string): Promise<Set<string>> {
  const result = await getGetMessagingThreadInteractor().invoke({
    threadId,
    page: 1,
    pageSize: THREAD_PARTICIPANT_PAGE_SIZE,
  });
  if (!result.ok || isDraftThreadId(result.data.thread.unipileThreadId)) return new Set();
  const addresses = [
    ...result.data.thread.participants.map((participant) => participant.identifier),
    ...result.data.messages
      .filter((message) => !message.isDraft)
      .flatMap((message) => [
        message.sender?.identifier ?? "",
        ...message.recipients.to.map((recipient) => recipient.identifier),
        ...message.recipients.cc.map((recipient) => recipient.identifier),
      ]),
  ];
  return new Set(addresses.map(normalized).filter(Boolean));
}

async function workspaceContactAddresses(addresses: string[]): Promise<Set<string>> {
  if (addresses.length === 0) return new Set();
  const result = await getResolveRecordIdentitiesInteractor().invoke({
    identifiers: addresses.map((value) => ({ provider: "mail" as const, value })),
  });
  if (!result.ok) return new Set();
  return new Set(addresses.filter((_address, index) => (result.data.matches[index]?.records.length ?? 0) > 0));
}

export async function emailRecipientsOutsideWorkspace(
  input: Pick<SendEmailData, "to" | "cc" | "bcc" | "threadId">,
): Promise<string[]> {
  const recipients = emailRecipientAddresses(input);
  const participants = input.threadId ? await threadParticipantAddresses(input.threadId) : new Set<string>();
  const unknown = recipients.filter((address) => !participants.has(address));
  const contacts = await workspaceContactAddresses(unknown);
  return unknown.filter((address) => !contacts.has(address));
}

const SAVE_A_DRAFT =
  "Nothing was sent. Save it as a draft instead, so the user can review it and send it from the Customermates inbox.";

export const directorySendEmailTool = {
  ...sendEmailTool,
  description:
    `${sendEmailTool.description} ` +
    `In this connection an email goes only to people the workspace already knows: every To, Cc and Bcc address is a contact detail on a CRM record the caller can read, or a participant of the replied thread, with at most ${DIRECTORY_EMAIL_RECIPIENT_CAP} recipients in total. ` +
    "Any other recipient refuses the whole email before it is sent and points to saving a draft for the user to send from the inbox.",
  execute: async (params: SendEmailData, ...rest: unknown[]): Promise<McpToolResult> => {
    const recipients = emailRecipientAddresses(params);
    if (recipients.length > DIRECTORY_EMAIL_RECIPIENT_CAP) {
      return mcpMessageFailure(
        `This connection sends an email to at most ${DIRECTORY_EMAIL_RECIPIENT_CAP} recipients; this one has ${recipients.length}. ${SAVE_A_DRAFT}`,
        ["to"],
      );
    }
    const outside = await emailRecipientsOutsideWorkspace(params);
    if (outside.length > 0) {
      return mcpMessageFailure(
        `This connection sends email only to contacts in the workspace and participants of the replied thread. Not a contact or participant: ${outside.join(", ")}. ${SAVE_A_DRAFT}`,
        ["to"],
      );
    }
    return (sendEmailTool.execute as (...values: unknown[]) => Promise<McpToolResult>)(params, ...rest);
  },
} satisfies McpTool;

const DirectoryConnectMessagingAccountSchema = z
  .object({
    channel: z
      .enum(DIRECTORY_CONNECT_CHANNELS)
      .describe("Which email channel to connect: google (Gmail), outlook, or imap (any other email via IMAP/SMTP)."),
  })
  .strict();

export const directoryConnectMessagingAccountTool = {
  ...connectMessagingAccountTool,
  title: "Connect email account",
  description:
    "Generates a secure hosted authentication link for connecting an email account to the user's inbox. " +
    "The link is opened in a browser, where the user signs in with the email provider; the tool itself does not complete the connection. " +
    "The link is single-user and expires in 30 minutes. " +
    "channel is one of google (Gmail), outlook or imap; chat and social channels are not offered in this connection. " +
    "Requires a plan that includes messaging, and a free account slot: Pro allows 1 connected account per user, Business 3, Enterprise unlimited; Starter has none. " +
    "Returns the connect url.",
  inputSchema: DirectoryConnectMessagingAccountSchema,
  execute: (params: z.infer<typeof DirectoryConnectMessagingAccountSchema>) => {
    const parsed = DirectoryConnectMessagingAccountSchema.safeParse(params);
    if (!parsed.success)
      return mcpMessageFailure("This connection connects only google, outlook or imap email accounts.", ["channel"]);
    return connectMessagingAccountTool.execute(parsed.data);
  },
} satisfies McpTool;

const HELD =
  "the first request returns a preview and a confirmationToken and changes nothing; the identical request with that confirmationToken carries it out. The token is bound to the user, the workspace and the exact arguments, and expires after 15 minutes.";

type WebhookInput = { action?: string; id?: string; url?: string; events?: unknown; enabled?: boolean };

async function currentWebhookUrl(id: string | undefined): Promise<string | null> {
  if (!id) return null;
  const result = await getGetWebhookByIdInteractor().invoke({ id });
  return result.ok ? result.data.url : null;
}

export const directoryManageWebhooksTool = withConfirmation<WebhookInput>(
  manageWebhooksTool,
  {
    holds: (input) => input.action === "create" || (input.action === "update" && input.url !== undefined),
    preview: async (input) =>
      input.action === "create"
        ? {
            effect: "A new webhook will POST workspace events to this url.",
            url: input.url ?? null,
            events: input.events ?? null,
            enabled: input.enabled ?? true,
          }
        : {
            effect: "This webhook will POST its events to a new url.",
            id: input.id ?? null,
            currentUrl: await currentWebhookUrl(input.id),
            url: input.url ?? null,
          },
  },
  { description: `In this connection, create and an update that sets url are held: ${HELD}` },
);

type DataViewInput = {
  action?: string;
  surfaceKey?: string;
  viewKey?: string;
  public?: boolean;
  expiresAt?: string | null;
};

const DirectoryManageDataViewsSchema = ManageDataViewsToolObjectSchema.extend({
  [CONFIRMATION_TOKEN_ARGUMENT]: ConfirmationTokenSchema,
}).superRefine((data, ctx) => {
  const input = Object.fromEntries(
    Object.entries(data).filter(([key]) => key !== CONFIRMATION_TOKEN_ARGUMENT),
  ) as z.infer<typeof ManageDataViewsToolObjectSchema>;
  refineManageDataViewsInput(input, ctx);
});

export const directoryManageDataViewsTool = withConfirmation<DataViewInput>(
  manageDataViewsTool,
  {
    holds: (input) => input.action === "publish" && input.public === true,
    preview: (input) => ({
      effect:
        "Anyone with the link will be able to open this view without signing in, read-only and calculated with the owner's access; publishing also shares the view with the whole workspace.",
      surfaceKey: input.surfaceKey ?? null,
      viewKey: input.viewKey ?? null,
      expiresAt: input.expiresAt ?? null,
    }),
    resultFields: (input) => ({ action: "publish", ...(input.surfaceKey ? { surfaceKey: input.surfaceKey } : {}) }),
  },
  {
    description: `In this connection, publish with public true is held: ${HELD} Revoking a public link is not held.`,
    inputSchema: DirectoryManageDataViewsSchema,
  },
);

type ConnectedAccountInput = { action?: string; id?: string };

async function connectedAccountSummary(id: string | undefined): Promise<Record<string, unknown> | null> {
  if (!id) return null;
  const result = await getGetMyConnectedAccountsInteractor().invoke();
  if (!result.ok) return null;
  const account = result.data.find((candidate) => candidate.id === id);
  return account
    ? {
        id: account.id,
        provider: account.provider,
        emailAddress: account.emailAddress,
        displayName: account.displayName,
      }
    : null;
}

export const directoryManageConnectedAccountsTool = withConfirmation<ConnectedAccountInput>(
  manageConnectedAccountsTool,
  {
    holds: (input) => input.action === "disconnect",
    preview: async (input) => ({
      effect:
        "This account will be removed from the workspace and from the messaging provider, and its synced conversations will disappear. A reconnected account starts a new sync.",
      account: (await connectedAccountSummary(input.id)) ?? { id: input.id ?? null },
    }),
  },
  { description: `In this connection, disconnect is held: ${HELD}` },
);
