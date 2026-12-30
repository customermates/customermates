import type { MessagingProvider } from "@/generated/prisma";
import type { RootStore } from "@/core/stores/root.store";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";
import type { LinkedinProduct } from "@/ee/messaging/provider";
import type { $ZodErrorTree } from "zod/v4/core";
import type { SendAttachment } from "@/ee/messaging/outbound/send-email.interactor";
import type { ExternalToast } from "sonner";

import { action, computed, makeObservable, observable, runInAction } from "mobx";
import { z } from "zod";
import { toast } from "sonner";

import {
  sendChatMessageAction,
  sendEmailAction,
  saveDraftAction,
  discardDraftAction,
  startChatAction,
  getMessagingThreadAction,
} from "../actions";

import { BaseFormStore } from "@/core/base/base-form.store";
import { isDraftThreadId } from "@/ee/messaging/provider";
import { isEmailProvider } from "@/features/records/record-identity-provider";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { errorDigest } from "@/core/errors/error-digest";
import { defaultEmailSettings } from "@/ee/messaging/email-settings";
import { composeEmailBodies } from "@/ee/messaging/outbound/email-signature";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DRAFT_REFUSAL_CODES, providerSendOutcome } from "@/ee/messaging/draft-send";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { fileSizeLabel } from "@/core/utils/format-bytes";

import { MAX_ATTACHMENTS_BYTES, toAttachmentInput } from "./attachment-input";
import { sendSavedDraft } from "./send-saved-draft";

export type NewThreadTarget = {
  connectedAccountId: string;
  recipients: Array<{ identifier: string; displayName: string | null }>;
  draftThreadId?: string;
};

type ThreadComposeForm = {
  provider: MessagingProvider | null;
  threadId: string;
  recipients: string[];
  body: string;
  subject: string;
  cc: string[];
  bcc: string[];
  linkedinProduct: LinkedinProduct;
  inmailSignature: string;
};

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

type DeliveryResult = Awaited<ReturnType<typeof sendEmailAction>>;

type Announce = (options: ExternalToast) => void;

type PendingDelivery = {
  message: MessagingMessageDto;
  composed?: ComposedMessage;
  files: File[];
  status: "sending" | "failed";
  retryable?: boolean;
  send: (attachments: SendAttachment[] | undefined) => Promise<DeliveryResult>;
  onSent?: (threadId: string | null) => void;
  onRefused?: (code: CustomErrorCode) => boolean;
  restore?: () => boolean;
  putDraftBack?: () => void;
  refused?: boolean;
  announce?: Announce;
};

type ReturnedText = { delivery: PendingDelivery; announce: Announce };

type NewChat = { threadId: string | null; sending?: Promise<void>; continuedIn?: number };

type DraftFile = MessagingMessageDto["attachmentsMeta"][number];

type ComposedSnapshot = {
  body: string;
  subject: string;
  cc: string[];
  bcc: string[];
  recipients: string[];
  linkedinProduct: LinkedinProduct;
  inmailSignature: string;
  draftFiles: DraftFile[];
};

type ComposedMessage = {
  generation: number;
  authorId: string | null;
  threadId: string;
  pageThreadId: string | null;
  target: NewThreadTarget | null;
  snapshot: ComposedSnapshot;
  files: File[];
  editing: { id: string; revision: string } | null;
  reopen: (() => boolean) | null;
  sourceContextKey: string | null;
};

function draftFilesOf(message: MessagingMessageDto): DraftFile[] {
  return isEmailProvider(message.provider) ? message.attachmentsMeta.filter((attachment) => attachment.fileId) : [];
}

function fileIdsOf(files: readonly DraftFile[]): string[] {
  return files.flatMap((file) => (file.fileId ? [file.fileId] : []));
}

const DRAFT_BINDING_LOST = new Set<string>([
  CustomErrorCode.draftMessageNotFound,
  CustomErrorCode.draftTargetMismatch,
  CustomErrorCode.draftAlreadySent,
]);

function isDraftRefusal(code: string | undefined): code is CustomErrorCode {
  return Boolean(code && DRAFT_REFUSAL_CODES.has(code));
}

function isKeptIn(threadId: string | undefined, { composed, message }: PendingDelivery): boolean {
  if (threadId === message.messagingThreadId) return true;
  return Boolean(threadId && message.messagingThreadId) && threadId === composed?.pageThreadId;
}

function wasNotSent(code: string | undefined): boolean {
  return !code || providerSendOutcome(code) === "rejected";
}

function watchOffline(): () => boolean {
  let offline = navigator.onLine === false;
  if (offline) window.addEventListener("online", () => (offline = false), { once: true });
  return () => offline;
}

export class ThreadComposeStore extends BaseFormStore<ThreadComposeForm> {
  showCcBcc = false;
  editingDraftId: string | null = null;
  editingDraftRevision: string | null = null;
  draftConflict = false;
  attachments: File[] = [];
  draftFiles: DraftFile[] = [];
  pendingAttachments: Record<string, File[]> = {};
  newThreadTarget: NewThreadTarget | null = null;
  sourceContextKey: string | null = null;
  detachedNewThread = false;
  isExpanded = false;
  cursorVersion = 0;
  private sourceActorId: string | null = null;
  private pendingDeliveries = new Map<string, PendingDelivery>();
  private lostThreadIds = new Set<string>();
  private sendToastIds = new Map<string, string>();
  private refusalToastId: string | null = null;
  private returnedText: ReturnedText | null = null;

  private onNewThreadDone: (() => void) | null = null;
  private onNewThreadSent: ((threadId: string | null) => boolean) | null = null;
  private onNewThreadRestore: (() => boolean) | null = null;
  private replyThreadId: string | null = null;
  private continuedThreadId: string | null = null;
  private newChat: NewChat = { threadId: null };
  private composeGeneration = 0;

  constructor(rootStore: RootStore) {
    super(rootStore, {
      provider: null,
      threadId: "",
      recipients: [],
      body: "",
      subject: "",
      cc: [],
      bcc: [],
      linkedinProduct: "classic",
      inmailSignature: "",
    });

    makeObservable<this, "pendingDeliveries" | "replyThreadId">(this, {
      showCcBcc: observable,
      editingDraftId: observable,
      editingDraftRevision: observable,
      draftConflict: observable,
      attachments: observable,
      draftFiles: observable.ref,
      pendingAttachments: observable,
      newThreadTarget: observable,
      sourceContextKey: observable,
      detachedNewThread: observable,
      isDetachedNewThread: computed,
      isExpanded: observable,
      cursorVersion: observable,
      replyThreadId: observable,
      pendingDeliveries: observable.shallow,
      isEmail: computed,
      isLinkedin: computed,
      isNewThread: computed,
      hasComposedContent: computed,
      isOpen: computed,
      expand: action,
      collapse: action,
      toggleCcBcc: action,
      addAttachments: action,
      removeAttachment: action,
      removeDraftFile: action,
      initialize: action,
      initializeNewThread: action,
      discardNewThread: action,
      detachNewThread: action,
      setNewThreadAccount: action,
      send: action,
      sendDraft: action,
      saveDraft: action,
      loadDraft: action,
      discardDraft: action,
      retrySend: action,
      resolveDraftConflict: action,
      editRefused: action,
    });
  }

  get isNewThread(): boolean {
    return !this.form.threadId && this.newThreadTarget !== null;
  }

  override get hasUnsavedChanges(): boolean {
    return super.hasUnsavedChanges || this.attachments.length > 0;
  }

  captureContext = () => {
    const generation = this.composeGeneration;
    return () => generation === this.composeGeneration;
  };
  captureNavigationDiscard = () => {
    this.forgetReturnedText();
    if (!this.sourceContextKey || !this.isNewThread) return undefined;
    const isCurrent = this.captureContext();
    return () => {
      if (isCurrent()) this.discardNewThread();
    };
  };
  get isDetachedNewThread() {
    return (
      this.detachedNewThread &&
      this.isNewThread &&
      this.sourceActorId !== null &&
      this.sourceActorId === this.rootStore.userStore?.user?.id
    );
  }
  detachNewThread = (sourceContextKey: string) => {
    if (
      this.sourceContextKey === sourceContextKey &&
      this.isNewThread &&
      (this.hasUnsavedChanges || this.isLoading) &&
      this.sourceActorId !== null &&
      this.sourceActorId === this.rootStore.userStore?.user?.id
    ) {
      this.detachedNewThread = true;
      return true;
    }
    return false;
  };

  discardNewThread = () => {
    if (!this.isNewThread || this.isLoading) return;
    this.onNewThreadDone?.();
    this.composeGeneration += 1;
    this.newThreadTarget = null;
    this.sourceContextKey = null;
    this.sourceActorId = null;
    this.detachedNewThread = false;
    this.onNewThreadDone = null;
    this.onNewThreadSent = null;
    this.onNewThreadRestore = null;
    this.replyThreadId = null;
    this.continuedThreadId = null;
    this.isExpanded = false;
    this.editingDraftId = null;
    this.editingDraftRevision = null;
    this.draftConflict = false;
    this.forgetReturnedText();
    this.attachments = [];
    this.draftFiles = [];
    this.showCcBcc = false;
    this.onInitOrRefresh({
      provider: null,
      threadId: "",
      recipients: [],
      body: "",
      subject: "",
      cc: [],
      bcc: [],
      linkedinProduct: "classic",
      inmailSignature: "",
    });
  };

  get hasComposedContent(): boolean {
    return this.form.body.trim().length > 0 || this.attachments.length > 0;
  }

  get isOpen(): boolean {
    return this.isExpanded || this.hasComposedContent || this.editingDraftId !== null || this.isLoading;
  }

  belongsTo = (threadId: string | undefined): boolean =>
    Boolean(threadId) && (threadId === this.replyThreadId || threadId === this.continuedThreadId);

  expand = () => {
    this.isExpanded = true;
  };

  collapse = () => {
    if (!this.continuedThreadId) this.isExpanded = false;
  };

  addAttachments = (files: File[]) => {
    if (this.isLoading) return;
    if (files.length === 0) return;

    const total = [...this.attachments, ...files].reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_ATTACHMENTS_BYTES) {
      this.toastError("Inbox.compose.attachTooLarge", {
        values: { max: fileSizeLabel(MAX_ATTACHMENTS_BYTES, this.rootStore.localeStore.locale) },
      });
      return;
    }

    this.attachments = [...this.attachments, ...files];
  };

  removeAttachment = (index: number) => {
    if (this.isLoading) return;
    this.attachments = this.attachments.filter((_, i) => i !== index);
  };

  removeDraftFile = (fileId: string) => {
    if (this.isLoading) return;
    this.draftFiles = this.draftFiles.filter((file) => file.fileId !== fileId);
  };

  private validateEmails(requireRecipients = false): boolean {
    if (!this.isEmail) return true;

    const error = this.t("Common.errors.invalidEmail");
    const email = z.email({ error });
    const result = z
      .object({
        recipients: z.array(email),
        cc: z.array(email),
        bcc: z.array(email),
      })
      .superRefine((value, ctx) => {
        if (requireRecipients && value.recipients.length + value.cc.length + value.bcc.length === 0) {
          ctx.addIssue({
            code: "custom",
            message: this.t("Common.errors.emailRecipientsRequired"),
            path: ["recipients"],
          });
        }
      })
      .safeParse({
        recipients: this.form.recipients,
        cc: this.form.cc,
        bcc: this.form.bcc,
      });

    if (result.success) {
      if (this.error) this.setError(undefined);
      return true;
    }

    this.setError(z.treeifyError(result.error) as $ZodErrorTree<typeof this.form>);
    return false;
  }

  private validateSend(): boolean {
    if (!this.validateEmails(true)) return false;
    const isEmail = this.isEmail;
    const isInmail = this.isNewThread && this.isLinkedin && this.form.linkedinProduct !== "classic";
    const result = z
      .object({ subject: z.string(), inmailSignature: z.string(), linkedinProduct: z.string() })
      .superRefine((value, ctx) => {
        const subjectMissing = !value.subject.trim();
        if (isEmail && subjectMissing) {
          ctx.addIssue({ code: "custom", message: this.t("Common.errors.subjectRequired"), path: ["subject"] });
          return;
        }
        if (!isInmail) return;
        if (subjectMissing) {
          ctx.addIssue({ code: "custom", message: this.t("Common.errors.inmailSubjectRequired"), path: ["subject"] });
          return;
        }
        if (value.linkedinProduct === "recruiter" && !value.inmailSignature.trim()) {
          ctx.addIssue({
            code: "custom",
            message: this.t("Common.errors.inmailSignatureRequired"),
            path: ["inmailSignature"],
          });
        }
      })
      .safeParse({
        subject: this.form.subject,
        inmailSignature: this.form.inmailSignature,
        linkedinProduct: this.form.linkedinProduct,
      });
    if (result.success) return true;
    this.setError(z.treeifyError(result.error) as $ZodErrorTree<typeof this.form>);
    return false;
  }

  get isEmail(): boolean {
    return this.form.provider ? isEmailProvider(this.form.provider) : false;
  }

  get isLinkedin(): boolean {
    return this.form.provider === "linkedin";
  }

  toggleCcBcc = () => {
    if (this.isLoading) return;
    this.showCcBcc = !this.showCcBcc;
  };

  initialize = (init: {
    provider: MessagingProvider;
    threadId: string;
    defaultSubject?: string | null;
    defaultRecipients?: string[];
    defaultCc?: string[];
  }) => {
    const continued = init.threadId === this.continuedThreadId;
    const typed = continued ? { body: this.form.body, attachments: this.attachments } : { body: "", attachments: [] };
    const subject = init.defaultSubject?.startsWith("Re:")
      ? init.defaultSubject
      : `Re: ${init.defaultSubject ?? ""}`.trim();
    if (!continued) this.leaveReturnedText();
    this.onNewThreadDone?.();
    this.composeGeneration += 1;
    this.showCcBcc = (init.defaultCc?.length ?? 0) > 0;
    this.editingDraftId = null;
    this.editingDraftRevision = null;
    this.draftConflict = false;
    this.attachments = typed.attachments;
    this.draftFiles = [];
    this.newThreadTarget = null;
    this.sourceContextKey = null;
    this.sourceActorId = null;
    this.detachedNewThread = false;
    this.onNewThreadDone = null;
    this.onNewThreadSent = null;
    this.onNewThreadRestore = null;
    this.replyThreadId = init.threadId;
    this.continuedThreadId = null;
    this.newChat.continuedIn = continued ? this.composeGeneration : undefined;
    this.forgetSentFiles();
    this.isExpanded &&= continued;
    this.onInitOrRefresh({
      provider: init.provider,
      threadId: init.threadId,
      recipients: init.defaultRecipients ?? [],
      body: "",
      subject,
      cc: init.defaultCc ?? [],
      bcc: [],
      linkedinProduct: "classic",
      inmailSignature: "",
    });
    this.form.body = typed.body;
  };

  setNewThreadAccount = (connectedAccountId: string) => {
    if (this.isLoading) return;
    if (this.newThreadTarget?.draftThreadId) return;
    if (this.newThreadTarget) this.newThreadTarget = { ...this.newThreadTarget, connectedAccountId };
    this.newChat = { threadId: null };
    this.form.linkedinProduct = "classic";
    this.form.inmailSignature = "";
  };

  initializeNewThread = (init: {
    sourceContextKey?: string;
    replyThreadId?: string;
    provider: MessagingProvider;
    connectedAccountId: string;
    recipients: Array<{ identifier: string; displayName: string | null }>;
    draftThreadId?: string;
    onDone?: () => void;
    onSent?: (threadId: string | null) => boolean;
    onRestore?: () => boolean;
  }) => {
    this.leaveReturnedText();
    this.onNewThreadDone?.();
    this.composeGeneration += 1;
    this.showCcBcc = false;
    this.editingDraftId = null;
    this.editingDraftRevision = null;
    this.draftConflict = false;
    this.attachments = [];
    this.draftFiles = [];
    this.detachedNewThread = false;
    this.sourceActorId = this.rootStore.userStore?.user?.id ?? null;
    this.onNewThreadDone = () => {
      runInAction(() => {
        this.detachedNewThread = false;
        this.sourceContextKey = null;
        this.sourceActorId = null;
      });
      init.onDone?.();
    };
    this.onNewThreadSent = init.onSent ?? null;
    this.onNewThreadRestore = init.onRestore ?? null;
    this.replyThreadId = init.replyThreadId ?? null;
    this.continuedThreadId = null;
    this.newChat = { threadId: null };
    this.forgetSentFiles();
    this.isExpanded = false;
    this.newThreadTarget = {
      connectedAccountId: init.connectedAccountId,
      recipients: init.recipients,
      draftThreadId: init.draftThreadId,
    };
    this.sourceContextKey = init.sourceContextKey ?? null;
    this.onInitOrRefresh({
      provider: init.provider,
      threadId: "",
      recipients: init.recipients.map((recipient) => recipient.identifier),
      body: "",
      subject: "",
      cc: [],
      bcc: [],
      linkedinProduct: "classic",
      inmailSignature: "",
    });
  };

  private buildOptimisticMessage = (opts: { isDraft: boolean; id?: string }): MessagingMessageDto => {
    const detail = this.rootStore.messagingThreadDetailStore;
    const attendee = (value: string) => ({
      attendeeId: value,
      identifier: value,
      displayName: null,
      records: [],
    });
    const connectedAccountId = this.newThreadTarget?.connectedAccountId ?? detail.thread?.connectedAccountId ?? "";
    const account = this.rootStore.connectedAccountsStore.items.find((item) => item.id === connectedAccountId);
    const bodyHtml = this.isEmail
      ? composeEmailBodies(
          this.form.body,
          account?.signature,
          account?.emailSettings ?? defaultEmailSettings(),
          "markdown",
        ).html
      : null;

    return {
      id: opts.id ?? `temp:${crypto.randomUUID()}`,
      messagingThreadId: this.form.threadId,
      connectedAccountId,
      providerMessageId: null,
      provider: this.form.provider as MessagingProvider,
      direction: "outbound",
      sender: {
        attendeeId: "",
        identifier: "",
        displayName: null,
        records: [],
        isSelf: true,
      },
      recipients: {
        to: this.form.recipients.map(attendee),
        cc: this.form.cc.map(attendee),
        bcc: this.form.bcc.map(attendee),
      },
      subject: this.isEmail ? this.form.subject : null,
      bodyText: this.form.body,
      bodyHtml,
      attachmentsMeta: [],
      isEvent: false,
      isDeleted: false,
      isHidden: false,
      isDraft: opts.isDraft,
      draftRevision: null,
      sentAt: new Date(),
      editedAt: null,
      reactions: [],
    };
  };

  private clearPending = (id: string) => {
    if (!(id in this.pendingAttachments)) return;
    this.pendingAttachments = Object.fromEntries(Object.entries(this.pendingAttachments).filter(([key]) => key !== id));
  };

  private forgetSentFiles = () => {
    this.pendingAttachments = Object.fromEntries(
      Object.entries(this.pendingAttachments).filter(([id]) => this.pendingDeliveries.has(id)),
    );
  };

  getPendingMessages = (threadId: string): MessagingMessageDto[] =>
    [...this.pendingDeliveries.values()]
      .filter((delivery) => isKeptIn(threadId, delivery))
      .map((delivery) => delivery.message);

  getDeliveryStatus = (messageId: string): "sending" | "failed" | undefined =>
    this.pendingDeliveries.get(messageId)?.status;

  private isShown = (id: string): boolean =>
    this.rootStore.messagingThreadDetailStore.messages.some((message) => message.id === id);

  private displayDelivery = (delivery: PendingDelivery) => {
    const { id } = delivery.message;
    const detail = this.rootStore.messagingThreadDetailStore;
    if (this.isShown(id)) detail.replaceMessageById(id, delivery.message);
    else if (isKeptIn(detail.thread?.id, delivery)) detail.appendMessage(delivery.message);
    else return;
    detail.setMessageStatus(id, delivery.status);
  };

  private displaySent = (delivery: PendingDelivery, sent: MessagingMessageDto | null | undefined) => {
    const { id } = delivery.message;
    const detail = this.rootStore.messagingThreadDetailStore;
    if (!detail.thread || !this.isShown(id)) return this.clearPending(id);
    const movesOn = isDraftThreadId(detail.thread.unipileThreadId);
    detail.clearMessageStatus(id);
    if (movesOn && !sent) return;
    this.clearPending(id);
    if (sent && (movesOn || sent.messagingThreadId === detail.thread.id)) detail.replaceMessageById(id, sent);
    else detail.removeMessageById(id);
  };

  private deliver = async (delivery: PendingDelivery): Promise<void> => {
    const id = delivery.message.id;
    if (this.pendingDeliveries.get(id)?.status === "sending") return;
    runInAction(() => {
      this.pendingDeliveries.set(id, { ...delivery, status: "sending" });
      if (delivery.files.length) this.pendingAttachments = { ...this.pendingAttachments, [id]: delivery.files };
      this.displayDelivery({ ...delivery, status: "sending" });
    });
    const detail = this.rootStore.messagingThreadDetailStore;
    const sendStarted = this.t("Inbox.compose.sendStarted");
    if (detail.showsMessage(id)) {
      this.dismissSendToast(id);
      detail.announce(sendStarted);
    } else {
      toast.info(sendStarted, {
        id: this.nextSendToastId(id),
        duration: 4000,
        action: undefined,
        description: this.t("Inbox.compose.sendInBackground"),
      });
    }
    const resultToast = () => {
      const options = {
        id: this.nextSendToastId(id),
        duration: Infinity,
        description: undefined,
        action: {
          label: this.t("Inbox.compose.retry"),
          onClick: () => runUserAction(() => this.retrySend(id)),
        },
      };
      return { options, finalOptions: { ...options, action: undefined } };
    };

    const failed = (retryable: boolean) =>
      runInAction(() => {
        const next = { ...delivery, status: "failed" as const, retryable };
        this.pendingDeliveries.set(id, next);
        this.displayDelivery(next);
        detail.announce("");
      });

    const textRestored = this.t("Inbox.compose.textRestored");
    const isStillOffline = watchOffline();
    let dispatched = false;
    let delivered = false;
    try {
      const attachments = delivery.files.length ? await Promise.all(delivery.files.map(toAttachmentInput)) : undefined;
      dispatched = true;
      const result = await delivery.send(attachments);
      if (!result.ok) {
        const code = "code" in result ? result.code : undefined;
        const retryable = "retryable" in result && result.retryable === true;
        const announce: Announce = (options) => this.showRefusal(result.error, options);
        if (isDraftRefusal(code) && delivery.onRefused) {
          this.withdraw(delivery);
          const { composed, onRefused } = delivery;
          let restored = false;
          runUserAction(() =>
            runInAction(() => {
              restored = onRefused(code);
              this.clearPending(id);
            }),
          );
          if (!restored) {
            if (!composed) return;
            const isChanged = code === CustomErrorCode.draftChanged;
            const kept = isChanged ? { ...composed, editing: null } : this.withoutLostDraft(composed, code);
            this.keepRefusedText(delivery, kept, announce);
            return;
          }
          const isBack = Boolean(delivery.restore);
          if (isBack) this.returnedText = { delivery, announce };
          if (!this.draftConflict) announce(this.nextRefusalOptions(isBack ? textRestored : undefined));
          return;
        }
        if (wasNotSent(code)) {
          if (this.takeBack(delivery, announce)) {
            announce(this.nextRefusalOptions(textRestored));
            return;
          }
          if (delivery.composed && !retryable) {
            this.withdraw(delivery);
            this.keepRefusedText(delivery, delivery.composed, announce);
            return;
          }
        }
        const { options, finalOptions } = resultToast();
        const toastOptions = retryable ? options : finalOptions;
        const { putDraftBack } = delivery;
        if (putDraftBack && wasNotSent(code) && !retryable) {
          runInAction(() => {
            this.pendingDeliveries.delete(id);
            putDraftBack();
            detail.announce("");
          });
        } else failed(retryable);
        if (!toastZodErrorTree(result.error, toastOptions))
          toast.error(this.t("ErrorCard.unexpectedError"), toastOptions);
        return;
      }

      const sent = result.data.message;
      const sentThreadId = result.data.threadId;
      const repeated = result.data.repeated;
      runInAction(() => {
        this.pendingDeliveries.delete(id);
        this.displaySent(delivery, sent);
      });
      delivered = true;
      this.rootStore.messagingThreadsStore.refreshInBackground();
      const recorded = sent || result.data.messageId || !isEmailProvider(delivery.message.provider);
      const sentNotice = repeated
        ? this.t("Inbox.compose.draftSentEarlier")
        : recorded
          ? this.t("Inbox.compose.messageSent")
          : this.t("Inbox.compose.messageSentPendingSync");
      const staysInView =
        detail.showsMessage(sent?.id ?? id) &&
        (sentThreadId !== null || !detail.thread || !isDraftThreadId(detail.thread.unipileThreadId));
      if (!repeated && recorded && staysInView) {
        this.dismissSendToast(id);
        detail.announce(sentNotice);
      } else {
        detail.announce("");
        toast.success(sentNotice, {
          id: this.nextSendToastId(id),
          duration: 4000,
          action: undefined,
          description: undefined,
        });
        this.sendToastIds.delete(id);
      }
      runUserAction(() => runInAction(() => delivery.onSent?.(sentThreadId)));
    } catch (error) {
      if (delivered) {
        reportApplicationError(error);
        return;
      }
      const offline = dispatched && Boolean(delivery.restore) && !errorDigest(error) && isStillOffline();
      const notSent = !dispatched || offline;
      const show: Announce = (options) =>
        toast.error(offline ? this.t("Inbox.compose.sendOffline") : this.t("ErrorCard.unexpectedError"), options);
      const report: Announce = (options) => {
        if (offline) show(options);
        else reportApplicationError(error, options);
      };
      if (notSent && this.takeBack(delivery, show)) {
        report(this.nextRefusalOptions(textRestored));
        return;
      }
      failed(notSent);
      const { options, finalOptions } = resultToast();
      report(notSent ? options : { ...finalOptions, description: this.t("Inbox.compose.sendOutcomeUnknown") });
    }
  };

  private withdraw = (delivery: PendingDelivery) => {
    const { id } = delivery.message;
    runInAction(() => {
      this.pendingDeliveries.delete(id);
      if (this.isShown(id)) this.rootStore.messagingThreadDetailStore.removeMessageById(id);
      this.rootStore.messagingThreadDetailStore.announce("");
    });
    this.dismissSendToast(id);
  };

  private takeBack = (delivery: PendingDelivery, announce: Announce): boolean =>
    runInAction(() => {
      if (!delivery.restore?.()) return false;
      this.withdraw(delivery);
      this.clearPending(delivery.message.id);
      this.returnedText = { delivery, announce };
      return true;
    });

  private forgetReturnedText = () => {
    this.returnedText = null;
    this.dismissRefusal();
  };

  private leaveReturnedText = () => {
    const returned = this.returnedText;
    this.forgetReturnedText();
    if (!returned || !this.hasComposedContent) return;
    const composed = { ...this.compose(), authorId: returned.delivery.composed?.authorId ?? null };
    this.keepRefusedText(
      returned.delivery,
      this.draftConflict ? { ...composed, editing: null } : composed,
      returned.announce,
    );
  };

  private nextSendToastId = (messageId: string): string => {
    this.dismissSendToast(messageId);
    const next = `send:${messageId}:${crypto.randomUUID()}`;
    this.sendToastIds.set(messageId, next);
    return next;
  };

  private dismissSendToast = (messageId: string) => {
    const previous = this.sendToastIds.get(messageId);
    if (previous) toast.dismiss(previous);
    this.sendToastIds.delete(messageId);
  };

  private nextRefusalOptions = (description?: string) => {
    this.dismissRefusal();
    this.refusalToastId = `draft-refusal:${crypto.randomUUID()}`;
    return { id: this.refusalToastId, duration: Infinity, description, action: undefined };
  };

  private showRefusal = (error: unknown, options: ExternalToast) => {
    if (!toastZodErrorTree(error, options)) toast.error(this.t("ErrorCard.unexpectedError"), options);
  };

  private dismissRefusal = () => {
    if (this.refusalToastId) toast.dismiss(this.refusalToastId);
    this.refusalToastId = null;
  };

  private keepRefusedText = (delivery: PendingDelivery, composed: ComposedMessage, announce: Announce) => {
    const { editing, files, snapshot } = composed;
    const id = editing?.id ?? `temp:${crypto.randomUUID()}`;
    const isLost = this.lostThreadIds.has(delivery.message.messagingThreadId);
    const messagingThreadId = isLost ? "" : delivery.message.messagingThreadId;
    const kept: PendingDelivery = {
      ...delivery,
      message: {
        ...delivery.message,
        id,
        messagingThreadId,
        bodyText: snapshot.body,
        attachmentsMeta: editing ? snapshot.draftFiles : [],
      },
      composed: isLost ? { ...composed, target: this.withoutLostThread(composed.target) } : composed,
      files,
      status: "failed",
      retryable: false,
      onRefused: undefined,
      refused: true,
      announce,
    };
    runInAction(() => {
      this.clearPending(delivery.message.id);
      this.pendingDeliveries.set(id, kept);
      if (files.length) this.pendingAttachments = { ...this.pendingAttachments, [id]: files };
      this.displayDelivery(kept);
    });
    announce({
      id: this.nextSendToastId(id),
      duration: Infinity,
      ...(messagingThreadId
        ? { description: this.t("Inbox.compose.textKept"), action: undefined }
        : {
            description: this.t("Inbox.compose.textKeptHere"),
            action: this.editAction(id),
            closeButton: false,
            dismissible: false,
          }),
    });
  };

  private loseThread = (threadId: string) => {
    this.lostThreadIds.add(threadId);
    for (const kept of [...this.pendingDeliveries.values()]) {
      const { announce, composed, message } = kept;
      if (!announce || !composed || message.messagingThreadId !== threadId) continue;
      this.pendingDeliveries.delete(message.id);
      this.rootStore.messagingThreadDetailStore.removeMessageById(message.id);
      this.dismissSendToast(message.id);
      this.keepRefusedText(kept, composed, announce);
    }
  };

  private editAction = (messageId: string): ExternalToast["action"] => ({
    label: this.t("Inbox.compose.draftEdit"),
    onClick: (event) => {
      event.preventDefault();
      if (!this.canEditRefused(messageId)) return;
      const edit = () => this.editRefused(messageId);
      if (this.hasUnsavedChanges) this.rootStore.navigationGuard.tryNavigate(edit);
      else edit();
    },
  });

  private compose = (): ComposedMessage => ({
    generation: this.composeGeneration,
    authorId: this.rootStore.userStore?.user?.id ?? null,
    threadId: this.form.threadId,
    pageThreadId: this.replyThreadId,
    target: this.newThreadTarget,
    sourceContextKey: this.sourceContextKey,
    reopen: this.onNewThreadRestore,
    editing:
      this.editingDraftId && this.editingDraftRevision
        ? { id: this.editingDraftId, revision: this.editingDraftRevision }
        : null,
    files: [...this.attachments],
    snapshot: {
      body: this.form.body,
      subject: this.form.subject,
      cc: [...this.form.cc],
      bcc: [...this.form.bcc],
      recipients: [...this.form.recipients],
      linkedinProduct: this.form.linkedinProduct,
      inmailSignature: this.form.inmailSignature,
      draftFiles: [...this.draftFiles],
    },
  });

  private restore = (composed: ComposedMessage): boolean => {
    const { target, reopen } = composed;
    const sameTarget = target
      ? !this.form.threadId && this.newThreadTarget?.connectedAccountId === target.connectedAccountId
      : this.form.threadId === composed.threadId;
    if (composed.generation !== this.composeGeneration || !sameTarget) return false;
    if (this.hasComposedContent || this.editingDraftId) return false;
    if (!(reopen ? reopen() : this.isEmail || this.isExpanded)) return false;
    this.fill(composed);
    this.sourceContextKey = composed.sourceContextKey;
    this.sourceActorId = composed.authorId;
    return true;
  };

  private restoreInStarted = (composed: ComposedMessage, chat: NewChat): boolean => {
    if (!chat.threadId || this.form.threadId !== chat.threadId || chat.continuedIn !== this.composeGeneration)
      return false;
    if (composed.editing || composed.snapshot.linkedinProduct !== "classic") return false;
    if (this.hasComposedContent || this.editingDraftId || !this.isExpanded) return false;
    this.fill(composed);
    return true;
  };

  private fill = ({ editing, files, snapshot, target }: ComposedMessage) => {
    if (target && this.isNewThread) this.newThreadTarget = target;
    this.form.body = snapshot.body;
    this.form.subject = snapshot.subject;
    this.form.recipients = snapshot.recipients;
    this.form.cc = snapshot.cc;
    this.form.bcc = snapshot.bcc;
    this.form.linkedinProduct = snapshot.linkedinProduct;
    this.form.inmailSignature = snapshot.inmailSignature;
    this.attachments = files;
    this.draftFiles = editing ? snapshot.draftFiles : [];
    this.editingDraftId = editing?.id ?? null;
    this.editingDraftRevision = editing?.revision ?? null;
    this.showCcBcc = this.isEmail && (this.form.cc.length > 0 || this.form.bcc.length > 0);
    this.cursorVersion += 1;
  };

  private withoutLostThread = (target: NewThreadTarget | null): NewThreadTarget | null => {
    if (!target?.draftThreadId) return target;
    this.lostThreadIds.add(target.draftThreadId);
    return { ...target, draftThreadId: undefined };
  };

  private withoutLostDraft = (composed: ComposedMessage, code: CustomErrorCode): ComposedMessage => {
    if (!DRAFT_BINDING_LOST.has(code)) return composed;
    return { ...composed, editing: null, target: this.withoutLostThread(composed.target) };
  };

  private restoreRefused = (code: CustomErrorCode, composed: ComposedMessage): boolean => {
    if (!this.restore(this.withoutLostDraft(composed, code))) {
      void this.rootStore.messagingThreadDetailStore.refresh();
      return false;
    }
    this.draftConflict = code === CustomErrorCode.draftChanged;
    return true;
  };

  private latestEditedDraft = async (): Promise<MessagingMessageDto | null | undefined> => {
    const draftId = this.editingDraftId;
    const threadId = this.form.threadId || this.newThreadTarget?.draftThreadId;
    if (!draftId || !threadId) return null;
    const detail = await getMessagingThreadAction(threadId);
    if (!detail.ok) return notifyIfWorkspaceChanged(detail) ? undefined : null;
    return detail.data.messages.find((message) => message.id === draftId && message.isDraft) ?? null;
  };

  private forgetLostDraft = () => {
    runInAction(() => {
      this.draftConflict = false;
      this.editingDraftId = null;
      this.editingDraftRevision = null;
      this.draftFiles = [];
      this.newThreadTarget = this.withoutLostThread(this.newThreadTarget);
      this.cursorVersion += 1;
    });
    this.toastError("Common.errors.draftMessageNotFound");
  };

  resolveDraftConflict = async (choice: "mine" | "latest"): Promise<void> => {
    if (this.isLoading || !this.draftConflict) return;
    const generation = this.composeGeneration;
    this.dismissRefusal();
    this.setIsLoading(true);
    let latest: MessagingMessageDto | null | undefined = null;
    try {
      latest = await this.latestEditedDraft();
    } finally {
      if (generation === this.composeGeneration) this.setIsLoading(false);
    }
    if (generation !== this.composeGeneration || latest === undefined) return;
    if (!latest?.draftRevision) return this.forgetLostDraft();
    if (choice === "latest") {
      this.forgetReturnedText();
      return this.loadDraft(latest);
    }
    const draftRevision = latest.draftRevision;
    runInAction(() => {
      this.draftConflict = false;
      this.editingDraftRevision = draftRevision;
    });
    await this.send();
  };

  canRetry = (messageId: string): boolean => this.pendingDeliveries.get(messageId)?.retryable !== false;

  canEditRefused = (messageId: string): boolean => {
    const kept = this.pendingDeliveries.get(messageId);
    return kept?.refused === true && kept.composed?.authorId === this.rootStore.userStore?.user?.id;
  };

  editRefused = (messageId: string) => {
    const kept = this.pendingDeliveries.get(messageId);
    if (this.isLoading || !kept?.composed || !this.canEditRefused(messageId)) return;
    this.dismissSendToast(messageId);
    this.leaveReturnedText();
    if (!kept.message.messagingThreadId) this.openInSheet(kept.message, kept.composed);
    this.fill(kept.composed);
    this.draftConflict = false;
    this.pendingDeliveries.delete(messageId);
    this.clearPending(messageId);
    this.rootStore.messagingThreadDetailStore.removeMessageById(messageId);
  };

  private openInSheet = ({ id, provider }: MessagingMessageDto, { sourceContextKey, target }: ComposedMessage) => {
    if (!target) return;
    this.initializeNewThread({
      sourceContextKey: sourceContextKey ?? id,
      provider,
      ...target,
      onRestore: () => false,
    });
    this.detachedNewThread = true;
  };

  send = async (): Promise<void> => {
    if (this.isLoading || this.draftConflict) return;
    if (this.isNewThread) return this.sendNewThread();
    if (!this.form.threadId || (!this.form.body.trim() && this.attachments.length === 0)) return;
    if (!this.validateSend()) return;
    this.forgetReturnedText();

    const isEmail = this.isEmail;
    const composed = this.compose();
    const { editing, files, snapshot, threadId } = composed;
    const draftBinding = editing ? { draftMessageId: editing.id, draftRevision: editing.revision } : {};
    const message = this.buildOptimisticMessage({ isDraft: false, id: this.editingDraftId ?? undefined });
    if (isEmail && snapshot.draftFiles.length) message.attachmentsMeta = [...snapshot.draftFiles];
    runInAction(() => {
      this.form.body = "";
      this.form.cc = [];
      this.form.bcc = [];
      this.attachments = [];
      this.draftFiles = [];
      this.editingDraftId = null;
      this.editingDraftRevision = null;
      this.draftConflict = false;
      this.isExpanded = !isEmail;
      this.cursorVersion += 1;
      this.onInitOrRefresh(this.form);
    });
    return this.deliver({
      message,
      composed,
      files,
      status: "sending",
      onRefused: editing ? (code) => this.restoreRefused(code, composed) : undefined,
      restore: isEmail ? undefined : () => this.restore(composed),
      send: (attachments) =>
        isEmail
          ? sendEmailAction({
              threadId,
              to: snapshot.recipients.map((identifier) => ({ identifier })),
              cc: snapshot.cc.length ? snapshot.cc : undefined,
              bcc: snapshot.bcc.length ? snapshot.bcc : undefined,
              subject: snapshot.subject,
              body: snapshot.body,
              bodyFormat: "markdown",
              attachments,
              ...(editing ? { fileIds: fileIdsOf(snapshot.draftFiles) } : {}),
              ...draftBinding,
            })
          : sendChatMessageAction({ threadId, text: snapshot.body, attachments, ...draftBinding }),
    });
  };

  private sendNewThread = async (): Promise<void> => {
    const target = this.newThreadTarget;
    if (!target || !this.validateSend()) return;
    if (!this.form.body.trim() && this.attachments.length === 0) return;
    this.forgetReturnedText();
    const { isEmail, isLinkedin } = this;
    const onDone = this.onNewThreadDone;
    const onSent = this.onNewThreadSent;
    const chat = this.newChat;
    const earlier = chat.sending;
    const composed = this.compose();
    const { editing, files, generation, snapshot } = composed;
    const draftBinding = editing ? { draftMessageId: editing.id, draftRevision: editing.revision } : {};
    const message = this.buildOptimisticMessage({ isDraft: false, id: this.editingDraftId ?? undefined });
    message.messagingThreadId = target.draftThreadId ?? this.replyThreadId ?? "";
    if (isEmail && snapshot.draftFiles.length) message.attachmentsMeta = [...snapshot.draftFiles];
    runInAction(() => {
      this.form.body = "";
      this.form.subject = "";
      this.form.cc = [];
      this.form.bcc = [];
      this.form.linkedinProduct = "classic";
      this.form.inmailSignature = "";
      this.attachments = [];
      this.draftFiles = [];
      this.editingDraftId = null;
      this.editingDraftRevision = null;
      this.draftConflict = false;
      this.isExpanded = !isEmail;
      this.cursorVersion += 1;
      if (target.draftThreadId) this.newThreadTarget = { ...target, draftThreadId: undefined };
      this.onInitOrRefresh(this.form);
    });
    const sending = this.deliver({
      message,
      composed,
      files,
      status: "sending",
      onRefused: editing ? (code) => this.restoreRefused(code, composed) : undefined,
      restore: isEmail ? undefined : () => this.restore(composed) || this.restoreInStarted(composed, chat),
      send: async (attachments) => {
        if (isEmail) {
          return sendEmailAction({
            connectedAccountId: target.connectedAccountId,
            to: snapshot.recipients.map((identifier) => ({
              identifier,
              display_name:
                target.recipients.find((recipient) => recipient.identifier === identifier)?.displayName ?? undefined,
            })),
            cc: snapshot.cc.length ? snapshot.cc : undefined,
            bcc: snapshot.bcc.length ? snapshot.bcc : undefined,
            subject: snapshot.subject.trim(),
            body: snapshot.body,
            bodyFormat: "markdown",
            attachments,
            ...(editing ? { fileIds: fileIdsOf(snapshot.draftFiles) } : {}),
            ...draftBinding,
          });
        }
        await earlier;
        const isDraftOfChat = !editing || target.draftThreadId === chat.threadId;
        if (chat.threadId && isDraftOfChat && snapshot.linkedinProduct === "classic") {
          message.messagingThreadId = chat.threadId;
          return sendChatMessageAction({ threadId: chat.threadId, text: snapshot.body, attachments, ...draftBinding });
        }
        return startChatAction({
          connectedAccountId: target.connectedAccountId,
          attendeeIdentifiers: snapshot.recipients,
          text: snapshot.body,
          attachments,
          ...draftBinding,
          ...(isLinkedin && snapshot.linkedinProduct !== "classic"
            ? {
                linkedinProduct: snapshot.linkedinProduct,
                inmailSubject: snapshot.subject.trim() || undefined,
                inmailSignature:
                  snapshot.linkedinProduct === "recruiter" ? snapshot.inmailSignature.trim() || undefined : undefined,
              }
            : {}),
        });
      },
      onSent: (threadId) => {
        chat.threadId = threadId ?? chat.threadId;
        if (editing && target.draftThreadId && target.draftThreadId !== chat.threadId)
          this.loseThread(target.draftThreadId);
        if (generation !== this.composeGeneration || this.hasUnsavedChanges || this.hasComposedContent) return;
        if (this.newThreadTarget?.connectedAccountId !== target.connectedAccountId) return;
        if (onSent?.(threadId) && !isEmail) this.continuedThreadId = threadId;
      },
    });
    chat.sending = sending;
    onDone?.();
    return sending;
  };

  sendDraft = async (draft: MessagingMessageDto): Promise<void> => {
    if (!draft.draftRevision || this.pendingDeliveries.get(draft.id)?.status === "sending") return;
    if (this.draftConflict && draft.id === this.editingDraftId) return;
    if (isEmailProvider(draft.provider) && !draft.subject?.trim()) {
      this.toastError("Common.errors.subjectRequired");
      return;
    }
    if (!this.returnedText) this.dismissRefusal();
    const detail = this.rootStore.messagingThreadDetailStore;
    const isInOpenThread = detail.thread?.id === draft.messagingThreadId || this.isShown(draft.id);
    const newThread =
      isInOpenThread &&
      Boolean(detail.thread && isDraftThreadId(detail.thread.unipileThreadId)) &&
      draft.messagingThreadId !== this.newChat.threadId;
    const generation = this.composeGeneration;
    const onSent = this.onNewThreadSent;
    const saved = { ...draft, draftRevision: draft.draftRevision };
    const email = isEmailProvider(draft.provider);
    const recipients =
      email || draft.recipients.to.length
        ? draft.recipients.to.map((recipient) => recipient.identifier)
        : detail.thread?.id === draft.messagingThreadId
          ? [...this.form.recipients]
          : [];
    let chat: NewChat = { threadId: null };
    const isBound = newThread && this.newThreadTarget?.draftThreadId === draft.messagingThreadId;
    if (this.newThreadTarget && isBound) {
      this.newThreadTarget = { ...this.newThreadTarget, draftThreadId: undefined };
      chat = this.newChat;
    }
    chat.sending = this.deliver({
      message: { ...draft, isDraft: false, draftRevision: null },
      files: [],
      status: "sending",
      onRefused: () => {
        if (detail.thread?.id === draft.messagingThreadId) void detail.refresh();
        return true;
      },
      putDraftBack: () => {
        if (this.isShown(draft.id)) {
          detail.replaceMessageById(draft.id, draft);
          detail.clearMessageStatus(draft.id);
        }
        const target = this.newThreadTarget;
        if (!isBound || generation !== this.composeGeneration || !target || target.draftThreadId) return;
        if (target.connectedAccountId !== draft.connectedAccountId) return;
        this.newThreadTarget = { ...target, draftThreadId: draft.messagingThreadId };
      },
      send: (attachments) => sendSavedDraft(saved, { newThread, recipients, attachments }),
      onSent: newThread
        ? (threadId) => {
            chat.threadId = threadId ?? chat.threadId;
            this.loseThread(draft.messagingThreadId);
            if (generation !== this.composeGeneration || this.hasUnsavedChanges || this.hasComposedContent) return;
            if (this.newThreadTarget?.connectedAccountId !== draft.connectedAccountId) return;
            if (onSent?.(threadId) && !email) this.continuedThreadId = threadId;
          }
        : undefined,
    });
    return chat.sending;
  };

  private startedWithoutDraft = async (chat: NewChat): Promise<string | undefined> => {
    await chat.sending;
    if (!chat.threadId) return undefined;
    const started = await getMessagingThreadAction(chat.threadId);
    if (!started.ok || started.data.messages.some((message) => message.isDraft)) return undefined;
    return chat.threadId;
  };

  saveDraft = async (): Promise<void> => {
    if (this.isLoading || this.draftConflict) return;
    if (!this.form.body.trim()) return;
    if (this.isLinkedin && this.isNewThread && this.form.linkedinProduct !== "classic") return;
    if (this.attachments.length > 0) {
      this.toastError("Inbox.compose.draftAttachmentsUnsupported");
      return;
    }

    const target = this.newThreadTarget;
    const threadId = this.form.threadId;
    if (!threadId && !target) return;
    if (!this.validateEmails()) return;

    const detail = this.rootStore.messagingThreadDetailStore;
    const generation = this.composeGeneration;
    const onDone = this.onNewThreadDone;
    const onSent = this.onNewThreadSent;
    const chat = this.newChat;
    const snapshot = {
      provider: this.form.provider,
      recipients: [...this.form.recipients],
      subject: this.form.subject,
      body: this.form.body,
      cc: [...this.form.cc],
      bcc: [...this.form.bcc],
      isEmail: this.isEmail,
      fileIds: fileIdsOf(this.draftFiles),
    };

    this.setIsLoading(true);
    try {
      const draftThreadId =
        threadId || target?.draftThreadId || (snapshot.isEmail ? undefined : await this.startedWithoutDraft(chat));
      const result = await saveDraftAction({
        ...(draftThreadId ? { threadId: draftThreadId } : { connectedAccountId: target?.connectedAccountId }),
        recipients: snapshot.recipients,
        subject: snapshot.isEmail ? snapshot.subject : undefined,
        body: snapshot.body,
        cc: snapshot.isEmail && snapshot.cc.length ? snapshot.cc : undefined,
        bcc: snapshot.isEmail && snapshot.bcc.length ? snapshot.bcc : undefined,
        fileIds: snapshot.isEmail ? snapshot.fileIds : undefined,
      });

      const activeContext =
        generation === this.composeGeneration &&
        this.form.provider === snapshot.provider &&
        this.form.threadId === threadId &&
        (this.newThreadTarget?.connectedAccountId ?? null) === (target?.connectedAccountId ?? null);
      if (!activeContext) return;

      if (!result.ok) {
        if (result.code === CustomErrorCode.threadNotFound && draftThreadId === target?.draftThreadId)
          return this.forgetLostDraft();
        this.setError(result.error);
        return;
      }

      const draft = result.data;
      const draftUnchanged =
        this.form.subject === snapshot.subject &&
        this.form.body === snapshot.body &&
        sameValues(this.form.recipients, snapshot.recipients) &&
        sameValues(this.form.cc, snapshot.cc) &&
        sameValues(this.form.bcc, snapshot.bcc) &&
        sameValues(fileIdsOf(this.draftFiles), snapshot.fileIds);
      const isDone = snapshot.isEmail && draftUnchanged && draft.messagingThreadId !== this.replyThreadId;
      runInAction(() => {
        this.draftConflict = false;
        if (target && !threadId)
          this.newThreadTarget = { ...target, draftThreadId: isDone ? undefined : draft.messagingThreadId };
        if (!draftUnchanged) {
          detail.removeMessageById(draft.id);
          this.editingDraftId = draft.id;
          this.editingDraftRevision = draft.draftRevision;
          return;
        }
        if (draftThreadId || (this.replyThreadId && !snapshot.isEmail)) {
          if (this.isShown(draft.id)) detail.replaceMessageById(draft.id, draft);
          else detail.appendMessage(draft);
        }
        this.forgetReturnedText();
        this.form.body = "";
        if (!threadId) this.form.subject = "";
        this.form.cc = [];
        this.form.bcc = [];
        this.attachments = [];
        this.draftFiles = [];
        this.editingDraftId = null;
        this.editingDraftRevision = null;
        this.onInitOrRefresh(this.form);
        this.rootStore.navigationGuard.continueAfterSave();
      });

      if (!threadId) {
        this.toastSuccess("Inbox.compose.draftSaved");
        if (draftUnchanged) {
          onDone?.();
          if (draft.messagingThreadId === chat.threadId && onSent?.(chat.threadId))
            runInAction(() => (this.continuedThreadId = chat.threadId));
        }
      }
    } finally {
      if (generation === this.composeGeneration) {
        runInAction(() => {
          this.setIsLoading(false);
          this.cursorVersion += 1;
        });
      }
    }
  };

  private fillFromMessage = (message: MessagingMessageDto) => {
    this.form.subject = message.subject ?? this.form.subject;
    this.form.body = message.bodyText ?? "";
    const recipients = message.recipients.to.map((attendee) => attendee.identifier).filter(Boolean);
    if (this.isEmail || recipients.length > 0) this.form.recipients = recipients;
    this.form.cc = message.recipients.cc.map((attendee) => attendee.identifier).filter(Boolean);
    this.form.bcc = message.recipients.bcc.map((attendee) => attendee.identifier).filter(Boolean);
    this.showCcBcc = this.isEmail && (this.form.cc.length > 0 || this.form.bcc.length > 0);
  };

  loadDraft = (draft: MessagingMessageDto) => {
    if (this.isLoading || this.pendingDeliveries.get(draft.id)?.status === "sending") return;
    this.leaveReturnedText();
    runInAction(() => {
      this.fillFromMessage(draft);
      this.attachments = [];
      this.draftFiles = draftFilesOf(draft);
      this.editingDraftId = draft.id;
      this.editingDraftRevision = draft.draftRevision;
      if (this.newThreadTarget && this.isNewThread)
        this.newThreadTarget = { ...this.newThreadTarget, draftThreadId: draft.messagingThreadId };
      this.draftConflict = false;
      this.cursorVersion += 1;
      this.rootStore.messagingThreadDetailStore.removeMessageById(draft.id);
    });
  };

  discardDraft = async (messageId: string, draftRevision: string): Promise<boolean> => {
    if (this.isLoading || this.pendingDeliveries.get(messageId)?.status === "sending") return false;
    const detail = this.rootStore.messagingThreadDetailStore;
    const generation = this.composeGeneration;
    const removed = detail.messages.find((message) => message.id === messageId);

    runInAction(() => {
      detail.removeMessageById(messageId);
      this.draftFiles = [];
      if (this.editingDraftId === messageId) {
        this.forgetReturnedText();
        this.editingDraftId = null;
        this.editingDraftRevision = null;
        this.form.body = "";
        this.form.cc = [];
        this.form.bcc = [];
        this.attachments = [];
      }
    });

    try {
      const result = await discardDraftAction({ messageId, draftRevision });
      if (result.ok) this.rootStore.messagingThreadsStore.refreshInBackground();
      else if (generation === this.composeGeneration) {
        runInAction(() => {
          if (removed) detail.appendMessage(removed);
        });
        if (!notifyIfWorkspaceChanged(result)) this.toastError("Inbox.compose.draftDiscardFailed");
      }
      return result.ok;
    } catch (error) {
      if (generation === this.composeGeneration) {
        runInAction(() => {
          if (removed) detail.appendMessage(removed);
        });
      }
      reportApplicationError(error);
      return false;
    }
  };

  retrySend = async (messageId: string): Promise<void> => {
    const pending = this.pendingDeliveries.get(messageId);
    if (pending) {
      if (pending.status !== "sending") await this.deliver(pending);
      return;
    }
    const message = this.rootStore.messagingThreadDetailStore.messages.find((entry) => entry.id === messageId);
    if (!message) return;
    const email = isEmailProvider(message.provider);
    await this.deliver({
      message,
      files: this.pendingAttachments[messageId] ?? [],
      status: "failed",
      send: (attachments) =>
        email
          ? sendEmailAction({
              threadId: message.messagingThreadId,
              to: message.recipients.to.map((recipient) => ({ identifier: recipient.identifier })),
              cc: message.recipients.cc.length
                ? message.recipients.cc.map((recipient) => recipient.identifier)
                : undefined,
              bcc: message.recipients.bcc.length
                ? message.recipients.bcc.map((recipient) => recipient.identifier)
                : undefined,
              subject: message.subject ?? "",
              body: message.bodyText ?? "",
              bodyFormat: "markdown",
              attachments,
            })
          : sendChatMessageAction({ threadId: message.messagingThreadId, text: message.bodyText ?? "", attachments }),
    });
  };
}
