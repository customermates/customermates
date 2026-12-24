import type { Data, Validated } from "@/core/validation/validation.utils";

import type { AttachmentMeta, MessagingAttendee, MessagingThread } from "../messaging.schema";
import type { MessagingMessageDto } from "../inbox/inbox.schema";
import type { FindUsableAccountRepo } from "../persistence/find-usable-account.repo";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { fail, failNotFound } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { isInteractorFailure } from "@/core/validation/validation.utils";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { isDraftThreadId } from "../provider";
import { isEmailProvider } from "@/features/records/record-identity-provider";
import { resolveStoredEmailSettings } from "../email-settings";
import { renderEmailMarkdown } from "./render-signature";
import { draftThreadRecipientSetsMatch, normalizeDraftThreadRecipients } from "../draft-thread";
import { MessagingMessageDtoSchema, toMessagingMessageDto } from "../inbox/inbox.schema";
import { EMPTY_ATTENDEE } from "../unipile.mappers";
import type { SaveDraftRepo } from "./save-draft.repo";
import type { EmailFileAttachments } from "./email-file-attachments";
import { EMAIL_FILE_ATTACHMENTS_MAX_COUNT, draftFileIds } from "./email-file-attachments";
import { runInTransaction } from "@/core/decorators/transaction-runner";

const DraftRecipientsSchema = z.array(z.string().min(1)).max(100).describe("Recipients to preserve with the draft");

const BaseSaveDraftSchema = z.object({
  threadId: z
    .uuid()
    .optional()
    .describe("Reply draft: the existing thread to draft on. Omit to draft a brand-new outbound conversation"),
  connectedAccountId: z
    .uuid()
    .optional()
    .describe("New outbound draft: the connected account to send from later. Required when threadId is omitted"),
  recipients: DraftRecipientsSchema.optional().describe(
    "Primary recipients to preserve with the draft. Required when threadId is omitted; use [] for Cc-only or Bcc-only email",
  ),
  subject: z.string().max(998).optional(),
  body: z.string().min(1).max(100_000).describe("Email drafts use Markdown; chat drafts use plain text"),
  cc: z.array(z.email()).max(100).optional(),
  bcc: z.array(z.email()).max(100).optional(),
  fileIds: z
    .array(z.uuid())
    .max(EMAIL_FILE_ATTACHMENTS_MAX_COUNT)
    .optional()
    .describe(
      "Email drafts only: files to attach, from a file value, a record's files list or an upload without recordId. Replaces the draft's attachments; omit to keep them, [] removes them",
    ),
});

export const SaveReplyDraftBodySchema = BaseSaveDraftSchema.omit({
  threadId: true,
  connectedAccountId: true,
}).strict();

export const SaveNewThreadDraftSchema = BaseSaveDraftSchema.omit({
  threadId: true,
})
  .extend({
    connectedAccountId: z.uuid().describe("Connected account the future conversation will send from"),
    recipients: DraftRecipientsSchema,
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.recipients.length + (d.cc?.length ?? 0) + (d.bcc?.length ?? 0) === 0) {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.emailRecipientsRequired },
        path: ["recipients"],
      });
    }
  });

export const SaveDraftSchema = BaseSaveDraftSchema.superRefine((d, ctx) => {
  if (!d.threadId && !d.connectedAccountId) {
    ctx.addIssue({
      code: "custom",
      params: { error: CustomErrorCode.sendEmailTargetRequired },
      path: ["threadId"],
    });
  }

  if (!d.threadId && (!d.recipients || d.recipients.length + (d.cc?.length ?? 0) + (d.bcc?.length ?? 0) === 0)) {
    ctx.addIssue({
      code: "custom",
      params: { error: CustomErrorCode.emailRecipientsRequired },
      path: ["recipients"],
    });
  }
});
export type SaveDraftData = Data<typeof SaveDraftSchema>;

type UsableAccount = Awaited<ReturnType<FindUsableAccountRepo["findUsableAccountByIdOrThrow"]>>;

type ResolvedDraftThread =
  | { ok: true; thread: MessagingThread; recipients: string[]; account?: UsableAccount }
  | { ok: true; thread: null; recipients: string[]; account: UsableAccount }
  | { ok: false; failure: Validated<MessagingMessageDto> };

function draftRecipient(identifier: string): MessagingAttendee {
  return { ...EMPTY_ATTENDEE, attendeeId: identifier, identifier };
}

@TenantInteractor({ resource: Resource.inboxMessages, manage: "create" })
export class SaveDraftInteractor extends AuthenticatedInteractor<SaveDraftData, MessagingMessageDto> {
  constructor(
    private repo: SaveDraftRepo,
    private accountRepo: FindUsableAccountRepo,
    private entitlements: EntitlementService,
    private files: Pick<EmailFileAttachments, "describe" | "bind">,
  ) {
    super();
  }

  @Validate(SaveDraftSchema)
  @ValidateOutput(MessagingMessageDtoSchema)
  async invoke(data: SaveDraftData): Validated<MessagingMessageDto> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const resolved = await this.resolveThread(data);
    if (!resolved.ok) return resolved.failure;

    const thread = resolved.thread;
    const provider = resolved.thread ? resolved.thread.provider : resolved.account.provider;
    const isEmail = isEmailProvider(provider);
    if (
      isEmail &&
      (!thread || isDraftThreadId(thread.unipileThreadId)) &&
      resolved.recipients.length + (data.cc?.length ?? 0) + (data.bcc?.length ?? 0) === 0
    )
      return fail(CustomErrorCode.emailRecipientsRequired, ["recipients"]);

    if (!isEmail && data.fileIds?.length) return fail(CustomErrorCode.draftFilesEmailOnly, ["fileIds"]);
    let files: { attachmentsMeta: AttachmentMeta[]; bindFileIds: string[] } | undefined;
    if (isEmail && data.fileIds) {
      const described = await this.files.describe(data.fileIds, thread ? { threadId: thread.id } : null);
      if (!described.ok) return described;
      files = described.data;
    }

    const account = resolved.thread
      ? (resolved.account ?? (await this.accountRepo.findUsableAccountByIdOrThrow(resolved.thread.connectedAccountId)))
      : resolved.account;

    let sender: MessagingAttendee;
    let bodyHtml: string | null = null;
    if (isEmail) {
      const email = resolveStoredEmailSettings(account.signature, account.signatureFields);
      bodyHtml = renderEmailMarkdown(data.body, email.settings.appearance).html;
      sender = {
        ...EMPTY_ATTENDEE,
        attendeeId: account.emailAddress ?? "",
        identifier: (account.emailAddress ?? "").toLowerCase(),
        displayName: account.displayName,
        isSelf: true,
      };
    } else {
      sender = (thread ? await this.repo.findSelfAttendeeForThread(thread.id) : null) ?? {
        ...EMPTY_ATTENDEE,
        isSelf: true,
      };
    }

    const content = {
      connectedAccountId: thread ? thread.connectedAccountId : account.id,
      provider,
      sender,
      subject: isEmail ? (data.subject ?? null) : null,
      bodyText: data.body,
      bodyHtml,
      recipients: {
        to: resolved.recipients.map(draftRecipient),
        cc: isEmail ? (data.cc ?? []).map((email) => draftRecipient(email.toLowerCase())) : [],
        bcc: isEmail ? (data.bcc ?? []).map((email) => draftRecipient(email.toLowerCase())) : [],
      },
      attachmentsMeta: files?.attachmentsMeta,
    };

    const draft = await runInTransaction(
      async () => {
        const saved = thread
          ? await this.repo.upsertThreadDraftOrThrow({ ...content, threadId: thread.id })
          : await this.repo.createConversationDraftOrThrow(content);
        if (files) {
          await this.files.bind({
            draftMessageId: saved.id,
            threadId: saved.messagingThreadId,
            keepFileIds: draftFileIds(files.attachmentsMeta),
            bindFileIds: files.bindFileIds,
          });
        }
        return saved;
      },
      { companyId: this.companyId },
    ).catch(unwoundFailure);
    if (isInteractorFailure(draft)) return draft;

    return { ok: true as const, data: toMessagingMessageDto(draft) };
  }

  private async resolveThread(data: SaveDraftData): Promise<ResolvedDraftThread> {
    if (data.threadId) {
      const thread = await this.repo.findThreadById(data.threadId);
      if (!thread) return { ok: false, failure: failNotFound(CustomErrorCode.threadNotFound, ["threadId"]) };
      const fallbackRecipients = thread.participants
        .filter((participant) => !participant.isSelf && participant.identifier)
        .map((participant) => participant.identifier);
      const recipients = normalizeDraftThreadRecipients(thread.provider, data.recipients ?? fallbackRecipients);
      if (!recipients) {
        return {
          ok: false,
          failure: fail(CustomErrorCode.invalidChannelValue, ["recipients"]),
        };
      }

      if (
        isDraftThreadId(thread.unipileThreadId) &&
        !draftThreadRecipientSetsMatch(thread.provider, fallbackRecipients, recipients)
      ) {
        return {
          ok: false,
          failure: fail(CustomErrorCode.draftToRecipientsLocked, ["recipients"]),
        };
      }

      return { ok: true, thread, recipients };
    }

    const account = await this.accountRepo.findUsableAccountByIdOrThrow(data.connectedAccountId ?? "");
    const recipients = normalizeDraftThreadRecipients(account.provider, data.recipients ?? []);
    if (!recipients) {
      return {
        ok: false,
        failure: fail(CustomErrorCode.invalidChannelValue, ["recipients"]),
      };
    }

    if (!isEmailProvider(account.provider) && recipients.length !== 1) {
      return {
        ok: false,
        failure: fail(CustomErrorCode.invalidChannelValue, ["recipients"]),
      };
    }

    return { ok: true, thread: null, recipients, account };
  }
}
