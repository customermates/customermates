import { z } from "zod";

import type { McpTool, McpToolResult } from "../mcp-tool";
import type { SendEmailData } from "@/ee/messaging/outbound/send-email.interactor";

import {
  getGetMessagingThreadInteractor,
  getGetMyConnectedAccountsInteractor,
  getGetWebhookByIdInteractor,
  getManageDataViewsInteractor,
  getResolveRecordIdentitiesInteractor,
} from "@/core/di";
import { isDraftThreadId } from "@/ee/messaging/provider";

import { connectMessagingAccountTool, sendEmailTool } from "../messaging.mcp-tools";
import { manageConnectedAccountsTool } from "../connected-account.mcp-tools";
import { manageWebhooksTool } from "../webhook.mcp-tools";
import { manageRoutinesTool } from "../routine.mcp-tools";
import { manageRulesTool } from "../rule.mcp-tools";
import { scheduleMeetingTool } from "../calendar-write.mcp-tools";
import { manageTeamTool } from "../admin.mcp-tools";
import {
  absoluteDataViewLink,
  manageDataViewsTool,
  ManageDataViewsToolObjectSchema,
  refineManageDataViewsInput,
} from "../data-view.mcp-tools";
import { mcpMessageFailure } from "../utils";
import { dataViewPath } from "@/core/data-view/data-view-paths";
import type { DataViewSurfaceKey } from "@/core/data-view/data-view-keys";
import { DIRECTORY_EMAIL_RECIPIENT_LIMIT } from "./recipient-limit";
import { CONFIRMATION_TOKEN_ARGUMENT, ConfirmationTokenSchema, withConfirmation } from "./confirmed-tool";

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
    `In this connection an email goes only to people the workspace already knows: every To, Cc and Bcc address is a contact detail on a CRM record the caller can read, or a participant of the replied thread, with at most ${DIRECTORY_EMAIL_RECIPIENT_LIMIT} recipients in total. ` +
    "Any other recipient refuses the whole email before it is sent and points to saving a draft for the user to send from the inbox.",
  execute: async (params: SendEmailData, ...rest: unknown[]): Promise<McpToolResult> => {
    const recipients = emailRecipientAddresses(params);
    if (recipients.length > DIRECTORY_EMAIL_RECIPIENT_LIMIT) {
      return mcpMessageFailure(
        `This connection sends an email to at most ${DIRECTORY_EMAIL_RECIPIENT_LIMIT} recipients; this one has ${recipients.length}. ${SAVE_A_DRAFT}`,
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

function changes(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== "action" && value !== undefined));
}

export const directoryManageWebhooksTool = withConfirmation<WebhookInput>(
  manageWebhooksTool,
  {
    holds: (input) => input.action === "create" || input.action === "update",
    preview: async (input) =>
      input.action === "create"
        ? {
            effect: "A new webhook will POST workspace events to this url.",
            url: input.url ?? null,
            events: input.events ?? null,
            enabled: input.enabled ?? true,
          }
        : {
            effect:
              "This webhook changes as listed; while it is enabled it POSTs the events it subscribes to to its url.",
            id: input.id ?? null,
            currentUrl: await currentWebhookUrl(input.id),
            changes: changes(input),
          },
  },
  { description: `In this connection, create and update are held: ${HELD}` },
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

async function isPublicView(input: DataViewInput): Promise<boolean> {
  if (!input.surfaceKey || !input.viewKey) return false;
  const result = await getManageDataViewsInteractor().invoke({
    action: "list",
    surfaceKey: input.surfaceKey,
    viewKey: input.viewKey,
  } as Parameters<ReturnType<typeof getManageDataViewsInteractor>["invoke"]>[0]);
  if (!result.ok) return false;
  const items = (result.data as { items?: { isPublic?: boolean }[] }).items ?? [];
  return items.some((item) => item.isPublic === true);
}

const PUBLIC_VIEW_CHANGES = ["update", "reset"];

async function heldViewLink(surfaceKey: string | undefined, viewKey: string): Promise<string | null> {
  const path = surfaceKey ? dataViewPath(surfaceKey as DataViewSurfaceKey) : null;
  return path ? absoluteDataViewLink(`${path}?view=${encodeURIComponent(viewKey)}`) : null;
}

export const directoryManageDataViewsTool = withConfirmation<DataViewInput>(
  manageDataViewsTool,
  {
    holds: async (input) =>
      (input.action === "publish" && input.public === true && Boolean(input.surfaceKey && input.viewKey)) ||
      (PUBLIC_VIEW_CHANGES.includes(input.action ?? "") && (await isPublicView(input))),
    preview: (input) =>
      input.action === "publish"
        ? {
            effect:
              "Anyone with the link will be able to open this view without signing in, read-only and calculated with the owner's access; publishing also shares the view with the whole workspace.",
            surfaceKey: input.surfaceKey ?? null,
            viewKey: input.viewKey ?? null,
            expiresAt: input.expiresAt ?? null,
          }
        : {
            effect:
              "This view has a public link: the change applies at once to what anyone with the link sees, without signing in.",
            surfaceKey: input.surfaceKey ?? null,
            viewKey: input.viewKey ?? null,
            changes: changes(input),
          },
    resultFields: async (input) => ({
      action: input.action ?? "publish",
      ...(input.surfaceKey ? { surfaceKey: input.surfaceKey } : {}),
      ...(input.viewKey ? { viewKey: input.viewKey, link: await heldViewLink(input.surfaceKey, input.viewKey) } : {}),
    }),
  },
  {
    description: `In this connection, publish with public true, and update or reset of a view that has a public link, are held: ${HELD} Revoking a public link is not held.`,
    inputSchema: DirectoryManageDataViewsSchema,
  },
);

const MATE_RUNS_UNATTENDED =
  "runs as Mate on the server under the owner's identity, without asking anyone again: there Mate can send email, chat messages and connection requests through the owner's connected accounts, and the limits of this connection do not apply. Actions that need an approval, such as publishing a post or deleting, are not carried out in an unattended run.";

type RoutineInput = { action?: string; id?: string; enabled?: boolean } & Record<string, unknown>;

export const directoryManageRoutinesTool = withConfirmation<RoutineInput>(
  manageRoutinesTool,
  {
    holds: (input) =>
      (input.action === "create" && input.enabled === true) ||
      (input.action === "update" && input.enabled !== false) ||
      input.action === "run_now",
    preview: (input) => ({
      effect:
        input.action === "run_now"
          ? `This routine starts now. It ${MATE_RUNS_UNATTENDED}`
          : input.action === "create"
            ? `A switched-on routine is created and runs this prompt on its trigger. It ${MATE_RUNS_UNATTENDED}`
            : `This routine changes as listed and, while it is switched on, keeps running on its trigger. It ${MATE_RUNS_UNATTENDED}`,
      routine: changes(input),
    }),
  },
  {
    description: `In this connection, create with enabled true, an update that does not switch the routine off, and run_now are held: ${HELD}`,
  },
);

type RuleInput = { action?: string; id?: string; enabled?: boolean } & Record<string, unknown>;

export const directoryManageRulesTool = withConfirmation<RuleInput>(
  manageRulesTool,
  {
    holds: (input) =>
      ((input.action === "create" || input.action === "update") && input.enabled !== false) ||
      input.action === "enable",
    preview: (input) => ({
      effect: `This rule will be live and run on its trigger, as its owner, without asking anyone again. An agent effect in it ${MATE_RUNS_UNATTENDED}`,
      rule: changes(input),
    }),
  },
  {
    description: `In this connection, create and update that leave the rule live (enabled not false), and enable, are held: ${HELD}`,
  },
);

type MeetingInput = {
  action?: string;
  attendees?: { email: string }[];
  sendInvites?: boolean;
} & Record<string, unknown>;

async function meetingAttendeesOutsideWorkspace(input: MeetingInput): Promise<string[]> {
  if (input.action !== "create" && input.action !== "update") return [];
  if (input.action === "create" && input.sendInvites === false) return [];
  const addresses = [...new Set((input.attendees ?? []).map((attendee) => normalized(attendee.email)))];
  const contacts = await workspaceContactAddresses(addresses);
  return addresses.filter((address) => !contacts.has(address));
}

export const directoryScheduleMeetingTool = withConfirmation<MeetingInput>(
  scheduleMeetingTool,
  {
    holds: async (input) => (await meetingAttendeesOutsideWorkspace(input)).length > 0,
    preview: async (input) => ({
      effect:
        "The calendar provider will email an invitation or update for this meeting, with its title, description and location, to these addresses that are not contacts in the workspace.",
      notContacts: await meetingAttendeesOutsideWorkspace(input),
      meeting: changes(input),
    }),
    resultFields: (input) => ({ action: input.action ?? "create" }),
  },
  {
    description: `In this connection, create or update that sends an invitation to an address that is not a contact in the workspace is held: ${HELD}`,
  },
);

type TeamInput = { action?: string; emails?: string[] } & Record<string, unknown>;

export const directoryManageTeamTool = withConfirmation<TeamInput>(
  manageTeamTool,
  {
    holds: (input) => input.action === "invite",
    preview: (input) => ({
      effect: "Each address receives a real invitation email from Customermates to join this workspace.",
      emails: input.emails ?? [],
    }),
    resultFields: () => ({ message: "No invitation was sent yet." }),
  },
  { description: `In this connection, invite is held: ${HELD}` },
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
