import type { RootStore } from "@/core/stores/root.store";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";

import { isObservableArray, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";
import { toast } from "sonner";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

const actions = vi.hoisted(() => ({
  getMessagingThreadAction: vi.fn(),
  discardDraftAction: vi.fn(),
  saveDraftAction: vi.fn(),
  sendChatMessageAction: vi.fn(),
  sendEmailAction: vi.fn(),
  startChatAction: vi.fn(),
}));
const attachmentInputs = vi.hoisted(() => ({
  toAttachmentInput: vi.fn(),
}));
const errors = vi.hoisted(() => ({ reportApplicationError: vi.fn(), runUserAction: (run: () => unknown) => run() }));

const workspaceNotice = vi.hoisted(() => ({ notifyIfWorkspaceChanged: vi.fn((_failure: unknown) => false) }));

vi.mock("../../actions", () => actions);
vi.mock("@/core/errors/workspace-changed-notice", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...workspaceNotice,
}));
vi.mock("@/core/errors/report-application-error", () => errors);
vi.mock("../attachment-input", () => ({
  MAX_ATTACHMENTS_BYTES: 25 * 1024 * 1024,
  toAttachmentInput: attachmentInputs.toAttachmentInput,
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({
  toastZodErrorTree: vi.fn(() => false),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

import { ThreadComposeStore } from "../thread-compose.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";

const ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_ACCOUNT_ID = "00000000-0000-4000-8000-000000000002";
const THREAD_ID = "00000000-0000-4000-8000-000000000003";
const OTHER_THREAD_ID = "00000000-0000-4000-8000-000000000006";
const DRAFT_ID = "00000000-0000-4000-8000-000000000004";
const DRAFT_THREAD_ID = "00000000-0000-4000-8000-000000000005";
const SENT_ID = "00000000-0000-4000-8000-000000000008";
const RECIPIENT = "recipient@example.com";
const DRAFT_REVISION = "2026-09-04T10:00:00.000Z";
const DRAFT_FILE = {
  id: "00000000-0000-4000-8000-000000000007",
  fileId: "00000000-0000-4000-8000-000000000007",
  name: "invoice.pdf",
  fileName: "invoice.pdf",
  mime: "application/pdf",
  size: 128,
};

function attendee(identifier: string) {
  return {
    records: [],
    attendeeId: identifier,
    displayName: null,
    identifier,
    pictureUrl: null,
    profileUrl: null,
    headline: null,
    occupation: null,
    isSelf: false,
    record: null,
  };
}

function message(overrides: Partial<MessagingMessageDto> & Pick<MessagingMessageDto, "provider">): MessagingMessageDto {
  const { provider, isDraft = true, draftRevision = isDraft ? DRAFT_REVISION : null, ...rest } = overrides;

  return {
    id: DRAFT_ID,
    messagingThreadId: THREAD_ID,
    connectedAccountId: ACCOUNT_ID,
    providerMessageId: null,
    provider,
    direction: "outbound",
    sender: { ...attendee("sender@example.com"), isSelf: true },
    recipients: { to: [attendee(RECIPIENT)], cc: [], bcc: [] },
    subject: provider === MessagingProvider.google ? "Re: Subject" : null,
    bodyText: "Prepared reply",
    bodyHtml: null,
    attachmentsMeta: [],
    isEvent: false,
    isDeleted: false,
    isHidden: false,
    isDraft,
    draftRevision,
    sentAt: new Date("2026-09-04T10:00:00.000Z"),
    editedAt: null,
    reactions: [],
    ...rest,
  };
}

function makeHarness(initialMessages: MessagingMessageDto[] = []) {
  const detail = {
    thread: { id: THREAD_ID, connectedAccountId: ACCOUNT_ID, unipileThreadId: "provider-thread" },
    messages: [...initialMessages],
    messageStatus: {} as Record<string, "sending" | "failed">,
    appendMessage: vi.fn((next: MessagingMessageDto) => {
      detail.messages = [...detail.messages, next];
    }),
    replaceMessageById: vi.fn((id: string, next: MessagingMessageDto) => {
      detail.messages = detail.messages.map((entry) => (entry.id === id ? next : entry));
    }),
    removeMessageById: vi.fn((id: string) => {
      detail.messages = detail.messages.filter((entry) => entry.id !== id);
      detail.messageStatus = Object.fromEntries(Object.entries(detail.messageStatus).filter(([key]) => key !== id));
    }),
    setMessageStatus: vi.fn((id: string, status: "sending" | "failed") => {
      detail.messageStatus = { ...detail.messageStatus, [id]: status };
    }),
    clearMessageStatus: vi.fn((id: string) => {
      detail.messageStatus = Object.fromEntries(Object.entries(detail.messageStatus).filter(([key]) => key !== id));
    }),
    refresh: vi.fn(() => Promise.resolve()),
    onScreen: false,
    showsMessage: (id: string) => detail.onScreen && detail.messages.some((entry) => entry.id === id),
    announce: vi.fn(),
  };
  const threads = { refreshInBackground: vi.fn() };
  const guard = new NavigationGuardController();
  const rootStore = {
    userStore: { user: { id: "compose-owner", companyId: "company" } },
    connectedAccountsStore: { items: [] },
    localeStore: { getTranslation: (key: string) => key },
    messagingThreadDetailStore: detail,
    messagingThreadsStore: threads,
    navigationGuard: guard,
  } as unknown as RootStore;

  return { detail, guard, threads, store: new ThreadComposeStore(rootStore) };
}

const failure = {
  ok: false as const,
  error: { errors: ["provider unavailable"] },
};

function sentResult(sent: MessagingMessageDto | null) {
  return {
    message: sent,
    messageId: sent?.id ?? null,
    threadId: sent?.messagingThreadId ?? null,
    providerMessageId: null,
    repeated: false,
  };
}

function chatStarted(threadId: string | null) {
  return { threadId, messageId: null, repeated: false };
}

type SentResult = ReturnType<typeof sentResult>;

function threadDetail(messages: MessagingMessageDto[]) {
  return { ok: true as const, data: { messages } };
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("ThreadComposeStore draft lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    attachmentInputs.toAttachmentInput.mockResolvedValue({});
  });

  it.each([
    {
      provider: MessagingProvider.google,
      result: sentResult(
        message({
          provider: MessagingProvider.google,
          isDraft: false,
          messagingThreadId: OTHER_THREAD_ID,
        }),
      ),
      expected: OTHER_THREAD_ID,
    },
    { provider: MessagingProvider.google, result: sentResult(null), expected: null },
    {
      provider: MessagingProvider.linkedin,
      result: chatStarted(OTHER_THREAD_ID),
      expected: OTHER_THREAD_ID,
    },
    {
      provider: MessagingProvider.linkedin,
      result: chatStarted(null),
      expected: null,
    },
  ])(
    "reports the canonical $provider thread after an unchanged cold draft is sent ($expected)",
    async ({ provider, result, expected }) => {
      const onSent = vi.fn();
      const draft = message({ provider, messagingThreadId: DRAFT_THREAD_ID });
      const { store } = makeHarness([draft]);
      store.initializeNewThread({
        provider,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
        draftThreadId: DRAFT_THREAD_ID,
        onSent,
      });
      store.loadDraft(draft);
      const sendAction = provider === MessagingProvider.google ? actions.sendEmailAction : actions.startChatAction;
      sendAction.mockResolvedValue({ ok: true, data: result });

      await store.send();

      expect(onSent).toHaveBeenCalledExactlyOnceWith(expected);
      expect(store.hasUnsavedChanges).toBe(false);
      expect(store.form.body).toBe("");
      expect(store.form.recipients).toEqual([RECIPIENT]);
      expect(store.editingDraftId).toBeNull();
    },
  );

  it("does not complete a failed cold draft send", async () => {
    const onSent = vi.fn();
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onSent,
    });
    store.loadDraft(draft);
    actions.sendEmailAction.mockResolvedValue(failure);

    await store.send();

    expect(onSent).not.toHaveBeenCalled();
    expect(store.form.body).toBe("");
    expect(store.hasUnsavedChanges).toBe(false);
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([
      expect.objectContaining({ bodyText: draft.bodyText, id: DRAFT_ID }),
    ]);
    expect(store.getDeliveryStatus(DRAFT_ID)).toBe("failed");
  });

  it("does not navigate for a cold draft response after switching to an existing reply", async () => {
    const onSent = vi.fn();
    const sent = deferred<{ ok: true; data: SentResult }>();
    actions.sendEmailAction.mockReturnValue(sent.promise);
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onSent,
    });
    store.loadDraft(draft);
    const sending = store.send();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });
    store.onChange("body", "Unsent existing reply");
    sent.resolve({
      ok: true,
      data: sentResult(
        message({
          provider: MessagingProvider.google,
          isDraft: false,
          messagingThreadId: OTHER_THREAD_ID,
        }),
      ),
    });
    await sending;

    expect(onSent).not.toHaveBeenCalled();
    expect(store.form.body).toBe("Unsent existing reply");
    expect(store.form.threadId).toBe(THREAD_ID);
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("marks a saved existing reply clean and preserves its subject and recipients for the next send", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const { store } = makeHarness([draft]);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Original subject",
      defaultRecipients: [RECIPIENT],
      defaultCc: ["copy@example.com"],
    });
    store.loadDraft(draft);
    store.onChange("body", "Updated saved reply");
    actions.saveDraftAction.mockResolvedValue({
      ok: true,
      data: { ...draft, bodyText: "Updated saved reply" },
    });

    await store.saveDraft();

    expect(store.form).toMatchObject({
      body: "",
      subject: draft.subject,
      cc: [],
      bcc: [],
      recipients: [RECIPIENT],
    });
    expect(store.hasUnsavedChanges).toBe(false);
    store.onChange("body", "Next unsent reply");
    expect(store.hasUnsavedChanges).toBe(true);
    actions.sendEmailAction.mockResolvedValue({ ok: false, error: {} });
    await store.send();
    expect(actions.sendEmailAction).toHaveBeenCalledWith(
      expect.objectContaining({ subject: draft.subject, body: "Next unsent reply" }),
    );
  });

  it("does not treat saving a cold draft as sending it", async () => {
    const onSent = vi.fn();
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onSent,
    });
    store.loadDraft(draft);
    actions.saveDraftAction.mockResolvedValue({ ok: true, data: draft });

    await store.saveDraft();

    expect(onSent).not.toHaveBeenCalled();
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("keeps edits made during a draft save dirty", async () => {
    const saving = deferred<{ ok: true; data: MessagingMessageDto }>();
    const draft = message({ provider: MessagingProvider.google });
    const { store } = makeHarness([draft]);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Original",
      defaultRecipients: [RECIPIENT],
    });
    store.loadDraft(draft);
    actions.saveDraftAction.mockReturnValue(saving.promise);
    const pending = store.saveDraft();
    store.onChange("body", "Newer unsaved changes");
    saving.resolve({ ok: true, data: draft });
    await pending;

    expect(store.form.body).toBe("Newer unsaved changes");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  describe("when somebody leaves while the draft is being saved", () => {
    function leaveDuringSave() {
      const saving = deferred<typeof failure | { ok: true; data: MessagingMessageDto }>();
      const draft = message({ provider: MessagingProvider.google });
      const { guard, store } = makeHarness([draft]);
      guard.register(store);
      store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
      store.loadDraft(draft);
      store.onChange("body", "Reworded reply");
      actions.saveDraftAction.mockReturnValue(saving.promise);
      const saved = store.saveDraft();
      const loadingOnLeaving: boolean[] = [];
      const navigate = vi.fn(() => void loadingOnLeaving.push(store.isLoading));
      expect(guard.tryNavigate(navigate)).toBe(false);
      return { draft, guard, loadingOnLeaving, navigate, saved, saving, store };
    }

    it("closes the question and leaves once the draft is saved", async () => {
      const { draft, guard, loadingOnLeaving, navigate, saved, saving } = leaveDuringSave();

      saving.resolve({ ok: true, data: draft });
      await saved;

      expect(guard.isPending).toBe(false);
      expect(navigate).toHaveBeenCalledOnce();
      expect(loadingOnLeaving).toEqual([false]);
    });

    it("keeps asking when the save fails", async () => {
      const { guard, navigate, saved, saving, store } = leaveDuringSave();

      saving.resolve(failure);
      await saved;

      expect(guard.isPending).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      expect(store.form.body).toBe("Reworded reply");
    });

    it("keeps asking when typing continued during the save", async () => {
      const { draft, guard, navigate, saved, saving, store } = leaveDuringSave();

      store.onChange("body", "Reworded reply and more");
      saving.resolve({ ok: true, data: draft });
      await saved;

      expect(guard.isPending).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      expect(store.form.body).toBe("Reworded reply and more");
    });

    it("stays on the page when the composer turns to another conversation before the answer", async () => {
      const { draft, guard, navigate, saved, saving, store } = leaveDuringSave();

      store.initialize({
        provider: MessagingProvider.google,
        threadId: OTHER_THREAD_ID,
        defaultRecipients: [RECIPIENT],
      });
      saving.resolve({ ok: true, data: draft });
      await saved;

      expect(guard.isPending).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it("binds the composer to the revision it just saved when typing continued during the save", async () => {
    const saving = deferred<{ ok: true; data: MessagingMessageDto }>();
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    actions.saveDraftAction.mockReturnValue(saving.promise);
    const pending = store.saveDraft();
    store.onChange("body", "Typed while saving");
    saving.resolve({
      ok: true,
      data: message({ provider: MessagingProvider.google, draftRevision: "2026-09-04T10:01:00.000Z" }),
    });
    await pending;

    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(store.editingDraftRevision).toBe("2026-09-04T10:01:00.000Z");
    expect(detail.messages.some((shown) => shown.id === DRAFT_ID)).toBe(false);
    expect(store.form.body).toBe("Typed while saving");
  });

  it("keeps saving a new email into the draft conversation it created when typing continued during the save", async () => {
    const saving = deferred<{ ok: true; data: MessagingMessageDto }>();
    const { store } = makeHarness();
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
    });
    store.onChange("subject", "New email");
    store.onChange("body", "First words");
    actions.saveDraftAction.mockReturnValue(saving.promise);
    const pending = store.saveDraft();
    store.onChange("body", "First words and more");
    saving.resolve({
      ok: true,
      data: message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID }),
    });
    await pending;

    expect(store.newThreadTarget?.draftThreadId).toBe(DRAFT_THREAD_ID);
    expect(store.editingDraftId).toBe(DRAFT_ID);
    actions.saveDraftAction.mockResolvedValue({
      ok: true,
      data: message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID }),
    });
    await store.saveDraft();
    expect(actions.saveDraftAction).toHaveBeenLastCalledWith(expect.objectContaining({ threadId: DRAFT_THREAD_ID }));
  });

  it("preserves derived chat recipients when a legacy chat draft has an empty to list", () => {
    const draft = message({
      provider: MessagingProvider.linkedin,
      recipients: { to: [], cc: [], bcc: [] },
    });
    const { store } = makeHarness([draft]);
    store.initialize({
      provider: MessagingProvider.linkedin,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });

    store.loadDraft(draft);

    expect(store.form.recipients).toEqual([RECIPIENT]);
    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(store.editingDraftRevision).toBe(DRAFT_REVISION);
  });

  it("passes the current to recipients when saving a reply draft", async () => {
    const first = "first@example.com";
    const second = "second@example.com";
    const saved = message({
      provider: MessagingProvider.google,
      recipients: { to: [attendee(first), attendee(second)], cc: [], bcc: [] },
    });
    actions.saveDraftAction.mockResolvedValue({ ok: true, data: saved });
    const { store } = makeHarness();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Subject",
      defaultRecipients: [first],
    });
    store.onChange("recipients", [first, second]);
    store.onChange("cc", ["cc@example.com"]);
    store.onChange("bcc", ["bcc@example.com"]);
    store.onChange("body", "Prepared reply");

    await store.saveDraft();

    expect(actions.saveDraftAction).toHaveBeenCalledOnce();
    const input = actions.saveDraftAction.mock.calls[0]?.[0];
    expect(input).toEqual(
      expect.objectContaining({
        threadId: THREAD_ID,
        recipients: [first, second],
        cc: ["cc@example.com"],
        bcc: ["bcc@example.com"],
        subject: "Re: Subject",
        body: "Prepared reply",
      }),
    );
    expect(isObservableArray(input?.recipients)).toBe(false);
    expect(isObservableArray(input?.cc)).toBe(false);
    expect(isObservableArray(input?.bcc)).toBe(false);
  });

  it("retains the draft id when a failed email send is retried", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const sent = message({ provider: MessagingProvider.google, isDraft: false });
    actions.sendEmailAction.mockResolvedValueOnce(failure).mockResolvedValueOnce({ ok: true, data: sentResult(sent) });
    const { detail, store } = makeHarness([draft]);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });
    store.loadDraft(draft);

    await store.send();
    expect(store.form.body).toBe("");
    await store.retrySend(DRAFT_ID);

    expect(actions.sendEmailAction).toHaveBeenCalledTimes(2);
    expect(actions.sendEmailAction).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
      }),
    );
    expect(actions.sendEmailAction).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
      }),
    );
    expect(detail.messages).toEqual([sent]);
  });

  it("clears the email reply body as soon as sending begins", async () => {
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const { store } = makeHarness();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Subject",
      defaultRecipients: [RECIPIENT],
    });
    store.onChange("body", "Message to send");

    const sending = store.send();

    expect(store.form.body).toBe("");
    await sending;
  });

  it("keeps an attachment send bound to the thread and provider that started it", async () => {
    const attachment = deferred<Record<string, never>>();
    attachmentInputs.toAttachmentInput.mockReturnValueOnce(attachment.promise);
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const { store } = makeHarness();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Subject",
      defaultRecipients: [RECIPIENT],
    });
    store.onChange("body", "Email from the first thread");
    store.addAttachments([{ name: "proof.txt", size: 5, type: "text/plain" } as File]);

    const sending = store.send();
    store.initialize({
      provider: MessagingProvider.linkedin,
      threadId: OTHER_THREAD_ID,
      defaultRecipients: ["linkedin-recipient"],
    });
    store.onChange("body", "Draft in the second thread");
    attachment.resolve({});
    await sending;

    expect(actions.sendEmailAction).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: THREAD_ID,
        body: "Email from the first thread",
      }),
    );
    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
    expect(store.form).toMatchObject({
      provider: MessagingProvider.linkedin,
      threadId: OTHER_THREAD_ID,
      body: "Draft in the second thread",
    });
  });

  it("keeps an attachment retry bound to the thread and provider that started it", async () => {
    const attachment = deferred<Record<string, never>>();
    attachmentInputs.toAttachmentInput.mockReturnValueOnce(attachment.promise);
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const failedMessage = message({
      provider: MessagingProvider.google,
      isDraft: false,
    });
    const { store } = makeHarness([failedMessage]);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Subject",
      defaultRecipients: [RECIPIENT],
    });
    store.pendingAttachments = {
      [DRAFT_ID]: [{ name: "proof.txt", size: 5, type: "text/plain" } as File],
    };

    const retrying = store.retrySend(DRAFT_ID);
    store.initialize({
      provider: MessagingProvider.linkedin,
      threadId: OTHER_THREAD_ID,
      defaultRecipients: ["linkedin-recipient"],
    });
    attachment.resolve({});
    await retrying;

    expect(actions.sendEmailAction).toHaveBeenCalledWith(expect.objectContaining({ threadId: THREAD_ID }));
    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
  });

  it("does not let an older new-thread completion clear or close the active compose", async () => {
    const firstSend = deferred<{ ok: true; data: SentResult }>();
    const secondSend = deferred<{ ok: true; data: SentResult }>();
    actions.sendEmailAction.mockReturnValueOnce(firstSend.promise).mockReturnValueOnce(secondSend.promise);
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const { store } = makeHarness();
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      onDone: firstDone,
    });
    store.onChange("subject", "First subject");
    store.onChange("body", "First message");

    const firstSending = store.send();
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: OTHER_ACCOUNT_ID,
      recipients: [{ identifier: "second@example.com", displayName: null }],
      onDone: secondDone,
    });
    expect(firstDone).toHaveBeenCalled();
    firstDone.mockClear();
    store.onChange("subject", "Second subject");
    store.onChange("body", "Second message");
    const secondSending = store.send();
    store.onChange("subject", "Next subject");
    store.onChange("body", "Next message");

    firstSend.resolve({ ok: true, data: sentResult(null) });
    await firstSending;

    expect(store.isLoading).toBe(false);
    expect(store.form).toMatchObject({
      subject: "Next subject",
      body: "Next message",
    });
    expect(store.newThreadTarget?.connectedAccountId).toBe(OTHER_ACCOUNT_ID);
    expect(firstDone).not.toHaveBeenCalled();
    expect(secondDone).toHaveBeenCalledOnce();

    secondSend.resolve({ ok: true, data: sentResult(null) });
    await secondSending;
    expect(secondDone).toHaveBeenCalledOnce();
  });

  it("releases a consumed cold-draft binding while preserving edits made during send", async () => {
    const sent = deferred<{ ok: true; data: SentResult }>();
    actions.sendEmailAction.mockReturnValue(sent.promise);
    const onDone = vi.fn();
    const onSent = vi.fn();
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onDone,
      onSent,
    });
    store.loadDraft(draft);

    const sending = store.send();
    store.onChange("body", "Next unsent message");
    sent.resolve({ ok: true, data: sentResult(null) });
    await sending;

    expect(actions.sendEmailAction).toHaveBeenCalledWith(
      expect.objectContaining({
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
        body: "Prepared reply",
      }),
    );
    expect(store.form.body).toBe("Next unsent message");
    expect(store.editingDraftId).toBeNull();
    expect(store.editingDraftRevision).toBeNull();
    expect(store.newThreadTarget?.draftThreadId).toBeUndefined();
    expect(onDone).toHaveBeenCalledOnce();
    expect(onSent).not.toHaveBeenCalled();
    expect(store.hasUnsavedChanges).toBe(true);

    actions.saveDraftAction.mockResolvedValue({
      ok: true,
      data: message({
        provider: MessagingProvider.google,
        messagingThreadId: OTHER_THREAD_ID,
      }),
    });
    await store.saveDraft();

    const savedInput = actions.saveDraftAction.mock.calls[0]?.[0];
    expect(savedInput).toEqual(
      expect.objectContaining({
        connectedAccountId: ACCOUNT_ID,
        body: "Next unsent message",
      }),
    );
    expect(savedInput).not.toHaveProperty("threadId");
  });

  it("does not apply an older draft-save result to a newly opened thread", async () => {
    const savedDraft = deferred<{ ok: true; data: MessagingMessageDto }>();
    actions.saveDraftAction.mockReturnValue(savedDraft.promise);
    const { detail, store } = makeHarness();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "First subject",
      defaultRecipients: [RECIPIENT],
    });
    store.onChange("body", "First draft");

    const saving = store.saveDraft();
    store.initialize({
      provider: MessagingProvider.linkedin,
      threadId: OTHER_THREAD_ID,
      defaultRecipients: ["linkedin-recipient"],
    });
    store.onChange("body", "Second draft");
    savedDraft.resolve({
      ok: true,
      data: message({ provider: MessagingProvider.google }),
    });
    await saving;

    expect(detail.messages).toEqual([]);
    expect(store.form).toMatchObject({
      provider: MessagingProvider.linkedin,
      threadId: OTHER_THREAD_ID,
      body: "Second draft",
    });
  });

  it("refreshes the thread list once a discard succeeds, so the row drops its draft preview", async () => {
    const draft = message({ provider: MessagingProvider.google });
    actions.discardDraftAction.mockResolvedValue({ ok: true, data: { threadId: DRAFT_THREAD_ID } });
    const { detail, threads, store } = makeHarness([draft]);

    await store.discardDraft(DRAFT_ID, DRAFT_REVISION);

    expect(detail.messages).toEqual([]);
    expect(threads.refreshInBackground).toHaveBeenCalledOnce();
  });

  it("leaves the thread list alone when a discard fails", async () => {
    const draft = message({ provider: MessagingProvider.google });
    actions.discardDraftAction.mockResolvedValue(failure);
    const { threads, store } = makeHarness([draft]);

    await store.discardDraft(DRAFT_ID, DRAFT_REVISION);

    expect(threads.refreshInBackground).not.toHaveBeenCalled();
  });

  it("restores an optimistically removed draft when exact-revision discard fails", async () => {
    const draft = message({ provider: MessagingProvider.google });
    actions.discardDraftAction.mockResolvedValue(failure);
    const { detail, store } = makeHarness([draft]);

    await store.discardDraft(DRAFT_ID, DRAFT_REVISION);

    expect(actions.discardDraftAction).toHaveBeenCalledWith({
      messageId: DRAFT_ID,
      draftRevision: DRAFT_REVISION,
    });
    expect(detail.messages).toEqual([draft]);
  });

  it("restores the optimistic draft and reports a rejected discard exactly once", async () => {
    const failure = new Error("offline");
    actions.discardDraftAction.mockRejectedValue(failure);
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);

    await expect(store.discardDraft(DRAFT_ID, DRAFT_REVISION)).resolves.toBe(false);

    expect(detail.messages).toEqual([draft]);
    expect(errors.reportApplicationError).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it("does not restore an older failed discard into a newly opened thread", async () => {
    let reject: (error: Error) => void = () => undefined;
    actions.discardDraftAction.mockReturnValue(
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
    );
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);
    const pending = store.discardDraft(DRAFT_ID, DRAFT_REVISION);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: OTHER_THREAD_ID,
    });
    const next = message({
      provider: MessagingProvider.google,
      id: "next",
      messagingThreadId: OTHER_THREAD_ID,
    });
    detail.messages = [next];

    reject(new Error("offline"));
    await pending;

    expect(detail.messages).toEqual([next]);
    expect(errors.reportApplicationError).toHaveBeenCalledOnce();
  });

  it.each(["reply", "new", "retry"])("reports a rejected %s send once as possibly sent", async (kind) => {
    const failure = new Error("offline");
    actions.sendEmailAction.mockRejectedValue(failure);
    const draft = message({
      provider: MessagingProvider.google,
      isDraft: false,
    });
    const { detail, store } = makeHarness(kind === "retry" ? [draft] : []);
    if (kind === "new") {
      store.initializeNewThread({
        provider: MessagingProvider.google,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
      });
    } else {
      store.initialize({
        provider: MessagingProvider.google,
        threadId: THREAD_ID,
        defaultRecipients: [RECIPIENT],
      });
    }

    store.onChange("body", "Unsent content");
    store.onChange("subject", "Subject");

    if (kind === "retry") await store.retrySend(DRAFT_ID);
    else await store.send();

    expect(errors.reportApplicationError).toHaveBeenCalledExactlyOnceWith(
      failure,
      expect.objectContaining({ action: undefined, description: expect.stringContaining("sendOutcomeUnknown") }),
    );
    expect(store.isLoading).toBe(false);
    if (kind === "new") {
      expect(store.form.body).toBe("");
      expect(store.getPendingMessages("")).toEqual([expect.objectContaining({ bodyText: "Unsent content" })]);
    } else expect(Object.values(detail.messageStatus)).toEqual(["failed"]);
  });

  it.each([
    {
      provider: MessagingProvider.google,
      action: actions.sendEmailAction,
      success: { ok: true as const, data: sentResult(null) },
    },
    {
      provider: MessagingProvider.linkedin,
      action: actions.startChatAction,
      success: { ok: true as const, data: chatStarted(THREAD_ID) },
    },
  ])("passes the loaded revision when sending a cold $provider draft", async ({ provider, action, success }) => {
    const draft = message({ provider, messagingThreadId: DRAFT_THREAD_ID });
    action.mockResolvedValue(success);
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);

    await store.send();

    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
      }),
    );
  });

  it("does not let a reopened cold draft switch its connected account", () => {
    const { store } = makeHarness();
    const savedDraftInit = {
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    };
    store.initializeNewThread(savedDraftInit);

    store.setNewThreadAccount(OTHER_ACCOUNT_ID);

    expect(store.newThreadTarget).toMatchObject({
      connectedAccountId: ACCOUNT_ID,
      draftThreadId: DRAFT_THREAD_ID,
    });
  });

  it.each(["sales_navigator", "recruiter"] as const)(
    "does not save a new LinkedIn %s compose as an incomplete draft",
    async (linkedinProduct) => {
      const { store } = makeHarness();
      store.initializeNewThread({
        provider: MessagingProvider.linkedin,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: "linkedin-recipient", displayName: null }],
      });
      store.onChange("body", "Prepared InMail");
      store.onChange("linkedinProduct", linkedinProduct);

      await store.saveDraft();

      expect(actions.saveDraftAction).not.toHaveBeenCalled();
    },
  );
});

describe("ThreadComposeStore new-thread ownership", () => {
  it("discards a guarded navigation draft but preserves a replacement compose initialized by confirmation", () => {
    const { store } = makeHarness();
    const guard = new NavigationGuardController();
    guard.register(store);
    const initialize = (recipient: string) =>
      store.initializeNewThread({
        provider: MessagingProvider.mail,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: recipient, displayName: null }],
        sourceContextKey: "record:owner",
      });
    initialize(RECIPIENT);
    store.onChange("body", "Discard on navigation");
    const navigate = vi.fn();
    expect(guard.tryNavigate(navigate)).toBe(false);
    guard.cancel();
    expect(store.form.body).toBe("Discard on navigation");
    expect(guard.tryNavigate(navigate)).toBe(false);
    guard.confirm();
    expect(navigate).toHaveBeenCalledOnce();
    expect(store.sourceContextKey).toBeNull();
    expect(store.newThreadTarget).toBeNull();
    initialize(RECIPIENT);
    store.onChange("body", "Discard only the earlier channel");
    guard.tryNavigate(() => initialize("replacement@example.com"));
    guard.confirm();
    expect(store.form.recipients).toEqual(["replacement@example.com"]);
    expect(store.newThreadTarget).not.toBeNull();
    expect(store.sourceContextKey).toBe("record:owner");
  });
  it("retains a detached record draft for the same actor and rejects another source or actor", () => {
    const { store } = makeHarness();
    store.initializeNewThread({
      provider: MessagingProvider.mail,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      sourceContextKey: "record:owner",
    });
    expect(store.detachNewThread("record:owner")).toBe(false);
    store.onChange("body", "Preserve through browser history");
    expect(store.detachNewThread("record:other")).toBe(false);
    expect(store.isDetachedNewThread).toBe(false);
    expect(store.detachNewThread("record:owner")).toBe(true);
    expect(store.isDetachedNewThread).toBe(true);
    expect(store.form).toMatchObject({ body: "Preserve through browser history", recipients: [RECIPIENT] });
    store.rootStore.userStore.user = { id: "other-actor" } as NonNullable<RootStore["userStore"]["user"]>;
    expect(store.isDetachedNewThread).toBe(false);
    expect(store.detachNewThread("record:owner")).toBe(false);
  });
  it("closes detached recovery only after a successful unchanged draft save", async () => {
    const { store } = makeHarness();
    store.initializeNewThread({
      provider: MessagingProvider.mail,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      sourceContextKey: "record:owner",
    });
    store.onChange("body", "Recovered draft");
    store.onChange("subject", "Recovered subject");
    store.detachNewThread("record:owner");
    actions.saveDraftAction.mockRejectedValueOnce(new Error("Connection lost"));
    await expect(store.saveDraft()).rejects.toThrow("Connection lost");
    expect(store.isDetachedNewThread).toBe(true);
    expect(store.form.body).toBe("Recovered draft");
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, data: message({ provider: MessagingProvider.mail }) });
    await store.saveDraft();
    expect(store.isDetachedNewThread).toBe(false);
    expect(store.sourceContextKey).toBeNull();
    expect(store.hasUnsavedChanges).toBe(false);
  });
  it("invalidates captured ownership when a different recipient starts a compose session", () => {
    const { store } = makeHarness();
    store.initializeNewThread({ provider: MessagingProvider.mail, connectedAccountId: ACCOUNT_ID, recipients: [] });
    const current = store.captureContext();
    expect(current()).toBe(true);
    store.initializeNewThread({
      provider: MessagingProvider.mail,
      connectedAccountId: OTHER_ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
    });
    expect(current()).toBe(false);
    expect(store.form.recipients).toEqual([RECIPIENT]);
  });

  it("guards an attachment-only draft and clears discarded new-thread state", () => {
    const { store } = makeHarness();
    store.initializeNewThread({
      provider: MessagingProvider.mail,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      sourceContextKey: "record:session",
    });
    const current = store.captureContext();
    store.addAttachments([new File(["local"], "local.txt", { type: "text/plain" })]);
    expect(store.hasUnsavedChanges).toBe(true);
    store.discardNewThread();
    expect(current()).toBe(false);
    expect(store.newThreadTarget).toBeNull();
    expect(store.sourceContextKey).toBeNull();
    expect(store.form).toMatchObject({ provider: null, recipients: [], body: "", subject: "" });
    expect(store.attachments).toEqual([]);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("does not discard an in-flight new-thread operation or an existing thread", () => {
    const { store } = makeHarness();
    store.initializeNewThread({ provider: MessagingProvider.mail, connectedAccountId: ACCOUNT_ID, recipients: [] });
    store.onChange("body", "Pending delivery");
    const current = store.captureContext();
    store.setIsLoading(true);
    store.discardNewThread();
    expect(current()).toBe(true);
    expect(store.form.body).toBe("Pending delivery");
    store.initialize({ provider: MessagingProvider.mail, threadId: THREAD_ID });
    store.onChange("body", "Existing reply");
    store.discardNewThread();
    expect(store.form).toMatchObject({ threadId: THREAD_ID, body: "Existing reply" });
  });
});

describe("ThreadComposeStore background delivery", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([MessagingProvider.google, MessagingProvider.linkedin])(
    "releases the %s composer and navigation before the provider completes",
    async (provider) => {
      const pending = deferred<{ ok: true; data: SentResult }>();
      const sendAction =
        provider === MessagingProvider.google ? actions.sendEmailAction : actions.sendChatMessageAction;
      sendAction.mockReturnValue(pending.promise);
      const { detail, store } = makeHarness();
      store.initialize({ provider, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
      store.onChange("body", "First message");
      const cursorVersion = store.cursorVersion;

      const sending = store.send();
      await store.send();
      expect(sendAction).toHaveBeenCalledOnce();
      expect(store.isLoading).toBe(false);
      expect(store.hasUnsavedChanges).toBe(false);
      expect(store.cursorVersion).toBe(cursorVersion + 1);
      expect(toast.info).toHaveBeenCalledWith(
        "Inbox.compose.sendStarted",
        expect.objectContaining({
          id: expect.any(String),
          description: "Inbox.compose.sendInBackground",
        }),
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(detail.messages).toEqual([expect.objectContaining({ bodyText: "First message" })]);
      store.onChange("body", "Second message");
      pending.resolve({
        ok: true,
        data: sentResult(message({ provider, isDraft: false, bodyText: "First message" })),
      });
      await sending;
      expect(store.form.body).toBe("Second message");
      expect(store.hasUnsavedChanges).toBe(true);
      expect(toast.success).toHaveBeenCalledWith("Inbox.compose.messageSent", expect.any(Object));
    },
  );

  it.each([false, true])(
    "sends a saved draft directly (cold: %s) without loading the editor or unrelated files",
    async (cold) => {
      const draft = message({ provider: MessagingProvider.google });
      const pending = deferred<{ ok: true; data: SentResult }>();
      actions.sendEmailAction.mockReturnValue(pending.promise);
      const { detail, store } = makeHarness([draft]);
      detail.thread.unipileThreadId = cold ? "draft_synthetic" : "provider-thread";
      store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
      store.onChange("body", "Unrelated unsent reply");
      const originalForm = { ...store.form };

      const sending = store.sendDraft(draft);
      await store.sendDraft(draft);
      store.loadDraft(draft);
      await store.discardDraft(draft.id, DRAFT_REVISION);
      expect(actions.sendEmailAction).toHaveBeenCalledOnce();
      expect(actions.sendEmailAction).toHaveBeenCalledWith(
        expect.objectContaining({
          ...(cold ? { connectedAccountId: ACCOUNT_ID } : { threadId: THREAD_ID }),
          draftMessageId: DRAFT_ID,
          draftRevision: DRAFT_REVISION,
          body: "Prepared reply",
          attachments: undefined,
        }),
      );
      expect(actions.discardDraftAction).not.toHaveBeenCalled();
      expect(store.form).toEqual(originalForm);
      expect(store.isLoading).toBe(false);
      pending.resolve({ ok: true, data: sentResult(null) });
      await sending;
      expect(store.form.body).toBe("Unrelated unsent reply");
    },
  );

  it.each(
    [
      { label: "subject", edit: (store: ThreadComposeStore) => store.onChange("subject", "Next subject") },
      {
        label: "To recipients",
        edit: (store: ThreadComposeStore) => store.onChange("recipients", ["next@example.com"]),
      },
      { label: "CC recipients", edit: (store: ThreadComposeStore) => store.onChange("cc", ["copy@example.com"]) },
      { label: "BCC recipients", edit: (store: ThreadComposeStore) => store.onChange("bcc", ["blind@example.com"]) },
      { label: "InMail product", edit: (store: ThreadComposeStore) => store.onChange("linkedinProduct", "recruiter") },
      {
        label: "InMail signature",
        edit: (store: ThreadComposeStore) => store.onChange("inmailSignature", "Next signature"),
      },
      {
        label: "attachments",
        edit: (store: ThreadComposeStore) => store.addAttachments([{ name: "next.txt", size: 5 } as File]),
      },
      { label: "sender", edit: (store: ThreadComposeStore) => store.setNewThreadAccount(OTHER_ACCOUNT_ID) },
    ].flatMap((change) => [false, true].map((sendSavedDraft) => ({ ...change, sendSavedDraft }))),
  )(
    "preserves newer $label changes after cold acceptance (Send draft: $sendSavedDraft)",
    async ({ label, edit, sendSavedDraft }) => {
      const pending = deferred<{ ok: true; data: SentResult }>();
      actions.sendEmailAction.mockReturnValue(pending.promise);
      const onSent = vi.fn();
      const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
      const { detail, store } = makeHarness([draft]);
      detail.thread.id = DRAFT_THREAD_ID;
      detail.thread.unipileThreadId = "draft_synthetic";
      store.initializeNewThread({
        provider: MessagingProvider.google,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
        draftThreadId: DRAFT_THREAD_ID,
        onSent,
      });
      if (!sendSavedDraft) store.loadDraft(draft);
      const sending = sendSavedDraft ? store.sendDraft(draft) : store.send();
      expect(store.hasUnsavedChanges).toBe(false);
      edit(store);
      const newerForm = { ...store.form };
      const newerAttachments = [...store.attachments];
      const newerAccountId = store.newThreadTarget?.connectedAccountId;
      expect(store.hasUnsavedChanges).toBe(label !== "sender");
      expect(store.hasComposedContent).toBe(label === "attachments");

      pending.resolve({
        ok: true,
        data: sentResult(
          message({ provider: MessagingProvider.google, isDraft: false, messagingThreadId: OTHER_THREAD_ID }),
        ),
      });
      await sending;

      expect(onSent).not.toHaveBeenCalled();
      expect(store.form).toEqual(newerForm);
      expect(store.attachments).toEqual(newerAttachments);
      expect(store.newThreadTarget?.connectedAccountId).toBe(newerAccountId);
      expect(store.isLoading).toBe(false);
      expect(actions.sendEmailAction).toHaveBeenCalledWith(
        expect.objectContaining({
          connectedAccountId: ACCOUNT_ID,
          to: [{ identifier: RECIPIENT }],
          subject: draft.subject,
          body: draft.bodyText,
          draftMessageId: DRAFT_ID,
          draftRevision: DRAFT_REVISION,
        }),
      );
      expect(toast.success).toHaveBeenCalledWith("Inbox.compose.messageSent", expect.any(Object));
    },
  );

  it("navigates an unchanged directly sent cold draft to its canonical conversation", async () => {
    const onSent = vi.fn();
    const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
    const { detail, store } = makeHarness([draft]);
    detail.thread.id = DRAFT_THREAD_ID;
    detail.thread.unipileThreadId = "draft_synthetic";
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onSent,
    });
    actions.sendEmailAction.mockResolvedValue({
      ok: true,
      data: sentResult(
        message({ provider: MessagingProvider.google, isDraft: false, messagingThreadId: OTHER_THREAD_ID }),
      ),
    });

    await store.sendDraft(draft);

    expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("shows a late rate limit and retries the original cold draft from another conversation", async () => {
    const rateLimit = {
      ok: false as const,
      error: { errors: ["Rate limit reached. Try again shortly."] },
      code: "unipileRateLimit",
      retryable: true,
    };
    const pending = deferred<typeof rateLimit>();
    actions.sendEmailAction
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
    const { detail, store } = makeHarness([draft]);
    detail.thread.id = DRAFT_THREAD_ID;
    detail.thread.unipileThreadId = "draft_synthetic";
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    const sending = store.sendDraft(draft);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
    detail.thread.id = OTHER_THREAD_ID;
    detail.messages = [];
    store.onChange("body", "Unrelated chat draft");
    pending.resolve(rateLimit);
    await sending;
    expect(toastZodErrorTree).toHaveBeenCalledWith(
      rateLimit.error,
      expect.objectContaining({
        action: expect.objectContaining({ label: "Inbox.compose.retry", onClick: expect.any(Function) }),
      }),
    );
    expect(store.getDeliveryStatus(DRAFT_ID)).toBe("failed");
    expect(detail.messages).toEqual([]);
    const options = vi.mocked(toastZodErrorTree).mock.calls.at(-1)?.[1];
    if (!options?.action || typeof options.action !== "object" || !("onClick" in options.action))
      throw new Error("Expected a retry action");
    options.action.onClick({} as ReactMouseEvent<HTMLButtonElement>);
    await vi.waitFor(() => expect(store.getDeliveryStatus(DRAFT_ID)).toBeUndefined());
    expect(actions.sendEmailAction).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        connectedAccountId: ACCOUNT_ID,
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
        to: [{ identifier: RECIPIENT }],
        body: "Prepared reply",
      }),
    );
    expect(store.form.body).toBe("Unrelated chat draft");
    expect(store.getDeliveryStatus(DRAFT_ID)).toBeUndefined();
    expect(detail.messages).toEqual([]);
    expect(toast.success).toHaveBeenCalledWith("Inbox.compose.messageSentPendingSync", {
      id: expect.stringMatching(new RegExp(`^send:${DRAFT_ID}:`)),
      duration: 4000,
      action: undefined,
      description: undefined,
    });
  });
});

describe("ThreadComposeStore message field", () => {
  beforeEach(() => vi.clearAllMocks());

  function openReply(provider: MessagingProvider = MessagingProvider.linkedin) {
    const harness = makeHarness();
    harness.store.initialize({ provider, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    harness.store.expand();
    return harness;
  }

  function openDraftConversation(provider: MessagingProvider, leads = true) {
    const harness = makeHarness();
    harness.detail.thread = {
      id: DRAFT_THREAD_ID,
      connectedAccountId: ACCOUNT_ID,
      unipileThreadId: "draft_synthetic",
    };
    const onSent = vi.fn(() => leads);
    harness.store.initializeNewThread({
      replyThreadId: DRAFT_THREAD_ID,
      provider,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
      onSent,
    });
    return { ...harness, onSent };
  }

  it("stays open and empty after a chat message and closes after an email", async () => {
    actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const chat = openReply().store;
    const email = openReply(MessagingProvider.google).store;
    chat.onChange("body", "Chat message");
    email.onChange("body", "Email reply");

    const sending = [chat.send(), email.send()];

    expect(chat.isOpen).toBe(true);
    expect(chat.form.body).toBe("");
    expect(email.isOpen).toBe(false);
    await Promise.all(sending);
    expect(chat.isOpen).toBe(true);
    expect(email.isOpen).toBe(false);
  });

  it("stays open after the first message of a chat and closes after the first email", async () => {
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(null) });
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const chat = openDraftConversation(MessagingProvider.linkedin).store;
    const email = openDraftConversation(MessagingProvider.google).store;
    chat.onChange("body", "First chat message");
    email.onChange("subject", "First subject");
    email.onChange("body", "First email");

    await Promise.all([chat.send(), email.send()]);

    expect(chat.isOpen).toBe(true);
    expect(email.isOpen).toBe(false);
  });

  it("is open for whatever it still holds and closes with its composer", () => {
    const draft = message({ provider: MessagingProvider.linkedin });
    const { store } = openReply();
    store.collapse();
    expect(store.isOpen).toBe(false);

    store.onChange("body", "Typed");
    expect(store.isOpen).toBe(true);
    store.onChange("body", "");
    store.addAttachments([{ name: "proof.txt", size: 5 } as File]);
    expect(store.isOpen).toBe(true);
    store.removeAttachment(0);
    expect(store.isOpen).toBe(false);
    store.setIsLoading(true);
    expect(store.isOpen).toBe(true);
    store.setIsLoading(false);
    store.loadDraft(draft);
    store.onChange("body", "");
    expect(store.isOpen).toBe(true);
  });

  it("starts closed in every conversation that is opened", () => {
    const { store } = openReply();

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
    expect(store.isOpen).toBe(false);
    store.expand();
    store.initializeNewThread({
      provider: MessagingProvider.linkedin,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
    });
    expect(store.isOpen).toBe(false);
    store.expand();
    store.discardNewThread();
    expect(store.isOpen).toBe(false);
  });

  it("sends a message that is only a file once when sending is asked for twice", async () => {
    attachmentInputs.toAttachmentInput.mockResolvedValue({});
    actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const { store } = openReply();
    store.addAttachments([{ name: "proof.txt", size: 5 } as File]);

    await Promise.all([store.send(), store.send()]);

    expect(actions.sendChatMessageAction).toHaveBeenCalledOnce();
  });

  it("holds nothing unsaved and saves no draft while it is open and empty", async () => {
    actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    const { store } = openReply();
    expect(store.hasUnsavedChanges).toBe(false);
    store.onChange("body", "Chat message");
    await store.send();

    await store.saveDraft();

    expect(store.isOpen).toBe(true);
    expect(store.hasUnsavedChanges).toBe(false);
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
  });

  it("asks for the cursor when a draft is opened and when saving one has unlocked the field", async () => {
    const draft = message({ provider: MessagingProvider.linkedin });
    actions.saveDraftAction.mockResolvedValue({ ok: true, data: draft });
    const { store } = openReply();
    const asked = store.cursorVersion;

    store.loadDraft(draft);
    expect(store.cursorVersion).toBe(asked + 1);

    await store.saveDraft();
    expect(store.cursorVersion).toBe(asked + 2);
  });

  const coldDraft = (provider: MessagingProvider = MessagingProvider.linkedin) =>
    message({ provider, messagingThreadId: DRAFT_THREAD_ID });

  it.each([
    { label: "the first chat message", start: (store: ThreadComposeStore) => typeAndSend(store, "First message") },
    { label: "a saved draft", start: (store: ThreadComposeStore) => store.sendDraft(coldDraft()) },
  ])("keeps what was typed on the way to the conversation $label started", async ({ start }) => {
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    const { onSent, store } = openDraftConversation(MessagingProvider.linkedin);
    await start(store);
    expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
    const file = { name: "proof.txt", size: 5 } as File;
    store.expand();
    store.onChange("body", "Second message");
    store.addAttachments([file]);
    store.collapse();

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });

    expect(store.form).toMatchObject({ threadId: OTHER_THREAD_ID, body: "Second message" });
    expect(store.attachments).toEqual([file]);
    expect(store.hasUnsavedChanges).toBe(true);
    actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    await store.send();
    expect(actions.sendChatMessageAction).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: OTHER_THREAD_ID, text: "Second message" }),
    );
  });

  it("opens no field that was closed while a saved draft was sent", async () => {
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    const { store } = openDraftConversation(MessagingProvider.linkedin);
    await store.sendDraft(coldDraft());

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });

    expect(store.isOpen).toBe(false);
  });

  it("opens the empty field of the conversation the first chat message started", async () => {
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    const { store } = openDraftConversation(MessagingProvider.linkedin);
    store.onChange("body", "First message");
    await store.send();
    store.collapse();

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });

    expect(store.isOpen).toBe(true);
    expect(store.hasUnsavedChanges).toBe(false);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
    expect(store.isOpen).toBe(false);
  });

  it.each([
    { label: "another conversation is opened", threadId: THREAD_ID },
    { label: "nobody is led to the new conversation", leads: false },
    { label: "the first message was an email", provider: MessagingProvider.google },
  ])(
    "starts closed and empty when $label",
    async ({ leads = true, provider = MessagingProvider.linkedin, threadId = OTHER_THREAD_ID }) => {
      actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      actions.sendEmailAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      const { onSent, store } = openDraftConversation(provider, leads);
      store.onChange("subject", "First subject");
      store.onChange("body", "First message");
      await store.send();
      expect(onSent).toHaveBeenCalledOnce();
      store.onChange("body", "Typed on the way");

      store.initialize({ provider, threadId });

      expect(store.form.body).toBe("");
      expect(store.isOpen).toBe(false);
    },
  );

  function typeAndSend(store: ThreadComposeStore, body: string) {
    store.onChange("body", body);
    return store.send();
  }

  it("sends the second message of a new chat to the conversation the first one is still starting", async () => {
    const first = deferred<{ ok: true; data: ReturnType<typeof chatStarted> }>();
    const second = deferred<{ ok: true; data: SentResult }>();
    actions.startChatAction.mockReturnValueOnce(first.promise);
    actions.sendChatMessageAction.mockReturnValueOnce(second.promise);
    const { onSent, store } = openDraftConversation(MessagingProvider.linkedin);

    const sending = [typeAndSend(store, "First message"), typeAndSend(store, "Second message")];
    first.resolve({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    await vi.waitFor(() => expect(actions.sendChatMessageAction).toHaveBeenCalledOnce());

    expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
    expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([
      expect.objectContaining({ bodyText: "Second message" }),
    ]);
    second.resolve({ ok: true, data: sentResult(null) });
    await Promise.all(sending);
    expect(actions.startChatAction).toHaveBeenCalledOnce();
    expect(actions.sendChatMessageAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threadId: OTHER_THREAD_ID, text: "Second message" }),
    );
  });

  it.each([
    { label: "a typed message", sendDraft: false },
    { label: "a saved draft", sendDraft: true },
  ])(
    "sends what was typed meanwhile to the conversation that $label has started and leads there",
    async ({ sendDraft }) => {
      const started = deferred<{ ok: true; data: ReturnType<typeof chatStarted> }>();
      actions.startChatAction.mockReturnValueOnce(started.promise);
      actions.sendChatMessageAction.mockResolvedValue({
        ok: true,
        data: { ...sentResult(null), threadId: OTHER_THREAD_ID },
      });
      const { onSent, store } = openDraftConversation(MessagingProvider.linkedin);
      const sending = sendDraft ? store.sendDraft(coldDraft()) : typeAndSend(store, "First message");
      store.onChange("body", "Second message");
      started.resolve({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      await sending;
      expect(onSent).not.toHaveBeenCalled();

      await store.send();

      expect(actions.startChatAction).toHaveBeenCalledOnce();
      expect(actions.sendChatMessageAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ threadId: OTHER_THREAD_ID, text: "Second message" }),
      );
      expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
    },
  );

  const outcomeUnknown = { ...failure, code: "unipileSendOutcomeUnknown" };

  it.each([
    { label: "sent", answer: { ok: true as const, data: sentResult(null) }, status: undefined },
    { label: "failed", answer: outcomeUnknown, status: "failed" },
  ])(
    "shows every message of a new chat until its page moves on, and the second one as $label",
    async ({ answer, status }) => {
      const first = deferred<{ ok: true; data: ReturnType<typeof chatStarted> }>();
      const second = deferred<typeof answer>();
      actions.startChatAction.mockReturnValueOnce(first.promise);
      actions.sendChatMessageAction.mockReturnValueOnce(second.promise);
      const { detail, store } = openDraftConversation(MessagingProvider.linkedin);
      const shown = () => detail.messages.map(({ id, bodyText }) => [bodyText, detail.messageStatus[id]]);

      const sending = [typeAndSend(store, "First message"), typeAndSend(store, "Second message")];
      store.onChange("body", "Third message");
      expect(shown()).toEqual([
        ["First message", "sending"],
        ["Second message", "sending"],
      ]);

      first.resolve({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      await sending[0];
      expect(shown()).toEqual([
        ["First message", undefined],
        ["Second message", "sending"],
      ]);

      second.resolve(answer);
      await sending[1];
      expect(shown()).toEqual([
        ["First message", undefined],
        ["Second message", status],
      ]);
    },
  );

  it("keeps a sent message with its file in the draft conversation until its page moves on", async () => {
    const file = { name: "proof.txt", size: 5 } as File;
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    const { detail, store } = openDraftConversation(MessagingProvider.linkedin);
    store.addAttachments([file]);

    const sending = typeAndSend(store, "First message");
    store.onChange("body", "Second message");
    await sending;

    const [shown] = detail.messages;
    expect(shown).toMatchObject({ bodyText: "First message" });
    expect(detail.messageStatus[shown.id]).toBeUndefined();
    expect(store.pendingAttachments).toEqual({ [shown.id]: [file] });
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
    expect(store.pendingAttachments).toEqual({});
  });

  it("shows a second message that was not sent although no chat has started", async () => {
    actions.startChatAction.mockResolvedValue(outcomeUnknown);
    const { detail, store } = openDraftConversation(MessagingProvider.linkedin);

    await Promise.all(["First message", "Second message"].map((text) => typeAndSend(store, text)));

    expect(detail.messages.map(({ id, bodyText }) => [bodyText, detail.messageStatus[id]])).toEqual([
      ["First message", "failed"],
      ["Second message", "failed"],
    ]);
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toHaveLength(2);
  });

  it("starts the chat with the second message when the first one was refused, and only then", async () => {
    actions.startChatAction
      .mockResolvedValueOnce(failure)
      .mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    actions.sendChatMessageAction
      .mockResolvedValueOnce(failure)
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const { store } = openDraftConversation(MessagingProvider.linkedin);

    await Promise.all(["First", "Second", "Third", "Fourth"].map((text) => typeAndSend(store, text)));

    expect(actions.startChatAction.mock.calls.map(([sent]) => sent.text)).toEqual(["First", "Second"]);
    expect(actions.sendChatMessageAction.mock.calls.map(([sent]) => [sent.threadId, sent.text])).toEqual([
      [OTHER_THREAD_ID, "Third"],
      [OTHER_THREAD_ID, "Fourth"],
    ]);
  });

  it.each([
    {
      label: "another sender",
      change: (store: ThreadComposeStore) => store.setNewThreadAccount(OTHER_ACCOUNT_ID),
      sent: { connectedAccountId: OTHER_ACCOUNT_ID },
    },
    {
      label: "an InMail",
      change: (store: ThreadComposeStore) => {
        store.onChange("linkedinProduct", "sales_navigator");
        store.onChange("subject", "Second subject");
      },
      sent: { linkedinProduct: "sales_navigator", inmailSubject: "Second subject" },
    },
  ])("starts a chat of its own for $label", async ({ change, sent }) => {
    actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    const { store } = openDraftConversation(MessagingProvider.linkedin, false);
    await typeAndSend(store, "First message");

    change(store);
    await typeAndSend(store, "Second message");

    expect(actions.startChatAction).toHaveBeenCalledTimes(2);
    expect(actions.startChatAction).toHaveBeenLastCalledWith(expect.objectContaining(sent));
    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
  });

  describe("and its draft for a new chat", () => {
    beforeEach(() => {
      for (const action of Object.values(actions)) action.mockReset();
      actions.getMessagingThreadAction.mockResolvedValue(threadDetail([]));
      actions.saveDraftAction.mockImplementation((data: { threadId?: string; body: string }) =>
        Promise.resolve({
          ok: true,
          data: message({
            provider: MessagingProvider.linkedin,
            messagingThreadId: data.threadId ?? OWN_DRAFT_THREAD_ID,
            bodyText: data.body,
          }),
        }),
      );
    });

    const OWN_DRAFT_THREAD_ID = "00000000-0000-4000-8000-000000000009";
    const savedInto = () =>
      actions.saveDraftAction.mock.calls.map(([data]) => [data.threadId ?? data.connectedAccountId, data.body]);

    function typeAndSave(store: ThreadComposeStore, body: string) {
      store.onChange("body", body);
      return store.saveDraft();
    }

    it.each([
      { label: "a typed message", sendDraft: false },
      { label: "a saved draft", sendDraft: true },
    ])("saves into the conversation that $label is still starting and leads there", async ({ sendDraft }) => {
      const started = deferred<{ ok: true; data: ReturnType<typeof chatStarted> }>();
      actions.startChatAction.mockReturnValueOnce(started.promise);
      const { onSent, store } = openDraftConversation(MessagingProvider.linkedin);
      const sending = sendDraft ? store.sendDraft(coldDraft()) : typeAndSend(store, "First message");

      const saving = typeAndSave(store, "For later");
      expect(actions.saveDraftAction).not.toHaveBeenCalled();
      started.resolve({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      await Promise.all([sending, saving]);

      expect(savedInto()).toEqual([[OTHER_THREAD_ID, "For later"]]);
      expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
      expect(store.form.body).toBe("");
    });

    it("does not touch a draft that already waits in the conversation it led to", async () => {
      actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      actions.getMessagingThreadAction.mockResolvedValue(
        threadDetail([message({ provider: MessagingProvider.linkedin, messagingThreadId: OTHER_THREAD_ID })]),
      );
      const { store } = openDraftConversation(MessagingProvider.linkedin, false);
      await typeAndSend(store, "First message");

      await typeAndSave(store, "For later");

      expect(savedInto()).toEqual([[ACCOUNT_ID, "For later"]]);
    });

    it("holds one draft for a chat that has not started, and shows it", async () => {
      actions.startChatAction.mockResolvedValue(outcomeUnknown);
      const { detail, store } = openDraftConversation(MessagingProvider.linkedin);
      await typeAndSend(store, "First message");
      const shown = () => detail.messages.map(({ bodyText, isDraft }) => [bodyText, isDraft]);

      await typeAndSave(store, "For later");
      expect(shown()).toEqual([
        ["First message", false],
        ["For later", true],
      ]);
      await typeAndSave(store, "Said better");

      expect(savedInto()).toEqual([
        [ACCOUNT_ID, "For later"],
        [OWN_DRAFT_THREAD_ID, "Said better"],
      ]);
      expect(shown()).toEqual([
        ["First message", false],
        ["Said better", true],
      ]);
    });

    it("sends the draft it shows as the start of the chat", async () => {
      actions.startChatAction
        .mockResolvedValueOnce(outcomeUnknown)
        .mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      const { detail, onSent, store } = openDraftConversation(MessagingProvider.linkedin);
      await typeAndSend(store, "First message");
      await typeAndSave(store, "For later");

      await store.sendDraft(detail.messages[1]);

      expect(actions.startChatAction).toHaveBeenLastCalledWith(
        expect.objectContaining({
          connectedAccountId: ACCOUNT_ID,
          attendeeIdentifiers: [RECIPIENT],
          text: "For later",
          draftMessageId: DRAFT_ID,
          draftRevision: DRAFT_REVISION,
        }),
      );
      expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
      expect(onSent).toHaveBeenCalledExactlyOnceWith(OTHER_THREAD_ID);
    });

    it("sends a draft that was changed while it was saved to the conversation that holds it", async () => {
      actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
      const { store } = openDraftConversation(MessagingProvider.linkedin, false);
      await typeAndSend(store, "First message");
      const saving = typeAndSave(store, "For later");
      store.onChange("body", "For now");
      await saving;

      await store.send();

      expect(actions.startChatAction).toHaveBeenCalledOnce();
      expect(actions.sendChatMessageAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          threadId: OTHER_THREAD_ID,
          text: "For now",
          draftMessageId: DRAFT_ID,
          draftRevision: DRAFT_REVISION,
        }),
      );
    });

    it("sends a draft that waits in the started conversation there and starts no second chat", async () => {
      actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      actions.sendChatMessageAction.mockResolvedValue({ ok: true, data: sentResult(null) });
      const { detail, store } = openDraftConversation(MessagingProvider.linkedin, false);
      await typeAndSend(store, "First message");
      await typeAndSave(store, "For later");

      await store.sendDraft(detail.messages[1]);

      expect(actions.startChatAction).toHaveBeenCalledOnce();
      expect(actions.sendChatMessageAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ threadId: OTHER_THREAD_ID, text: "For later", draftMessageId: DRAFT_ID }),
      );
    });

    it("sends the changed draft of the page to its own recipient and never to the started conversation", async () => {
      actions.startChatAction.mockResolvedValue({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
      const { store } = openDraftConversation(MessagingProvider.linkedin, false);
      await typeAndSend(store, "First message");

      store.loadDraft(coldDraft());
      await typeAndSend(store, "Said better");

      expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
      expect(actions.startChatAction).toHaveBeenCalledTimes(2);
      expect(actions.startChatAction).toHaveBeenLastCalledWith(
        expect.objectContaining({
          connectedAccountId: ACCOUNT_ID,
          attendeeIdentifiers: [RECIPIENT],
          text: "Said better",
          draftMessageId: DRAFT_ID,
        }),
      );
    });

    it("saves the next text apart from a refused draft that the page had already let go", async () => {
      actions.startChatAction.mockResolvedValueOnce(outcomeUnknown).mockResolvedValueOnce(failure);
      const { store } = openDraftConversation(MessagingProvider.linkedin);
      await typeAndSend(store, "First message");

      await store.sendDraft(coldDraft());
      await typeAndSave(store, "For later");

      expect(savedInto()).toEqual([[ACCOUNT_ID, "For later"]]);
    });

    it("saves the next text with the sender chosen while the draft was refused", async () => {
      const answer = deferred<typeof failure>();
      actions.startChatAction.mockReturnValueOnce(answer.promise);
      const { store } = openDraftConversation(MessagingProvider.linkedin);
      const sending = store.sendDraft(coldDraft());
      store.setNewThreadAccount(OTHER_ACCOUNT_ID);
      answer.resolve(failure);
      await sending;

      await typeAndSave(store, "For later");

      expect(savedInto()).toEqual([[OTHER_ACCOUNT_ID, "For later"]]);
    });

    it("changes the draft it shows also after another message was sent", async () => {
      actions.startChatAction.mockResolvedValue(outcomeUnknown);
      const { detail, store } = openDraftConversation(MessagingProvider.linkedin);
      await typeAndSend(store, "First message");
      await typeAndSave(store, "For later");
      await typeAndSend(store, "For now");

      store.loadDraft(detail.messages[1]);
      await typeAndSave(store, "Said better");

      expect(savedInto()).toEqual([
        [ACCOUNT_ID, "For later"],
        [OWN_DRAFT_THREAD_ID, "Said better"],
      ]);
    });

    it("shows a message that was not sent beside the draft it saved before", async () => {
      actions.startChatAction.mockResolvedValue(outcomeUnknown);
      const { detail, store } = openDraftConversation(MessagingProvider.linkedin);
      await typeAndSend(store, "First message");
      await typeAndSave(store, "For later");

      await typeAndSend(store, "For now");

      expect(detail.messages.map(({ id, bodyText }) => [bodyText, detail.messageStatus[id]])).toEqual([
        ["First message", "failed"],
        ["For later", undefined],
        ["For now", "failed"],
      ]);
    });

    describe("by email", () => {
      const firstEmailSent = async () => {
        actions.sendEmailAction.mockResolvedValueOnce({
          ok: true,
          data: { ...sentResult(null), threadId: OTHER_THREAD_ID },
        });
        const harness = openDraftConversation(MessagingProvider.google, false);
        harness.store.onChange("subject", "First subject");
        await typeAndSend(harness.store, "First email");
        return harness;
      };

      it("saves every next one in a conversation of its own and leaves the page as it is", async () => {
        const { detail, store } = await firstEmailSent();
        const shown = detail.messages;

        for (const body of ["Second email", "Third email"]) {
          store.onChange("subject", "Next subject");
          await typeAndSave(store, body);
        }

        expect(savedInto()).toEqual([
          [ACCOUNT_ID, "Second email"],
          [ACCOUNT_ID, "Third email"],
        ]);
        expect(detail.messages).toEqual(shown);
      });

      it("lets go of a draft that was changed while it was saved as soon as it is saved again", async () => {
        const { store } = await firstEmailSent();
        store.onChange("subject", "Next subject");
        const saving = typeAndSave(store, "Second email");
        store.onChange("body", "Second email, said better");
        await saving;
        await store.saveDraft();

        store.onChange("subject", "Next subject");
        await typeAndSave(store, "Third email");

        expect(savedInto()).toEqual([
          [ACCOUNT_ID, "Second email"],
          [OWN_DRAFT_THREAD_ID, "Second email, said better"],
          [ACCOUNT_ID, "Third email"],
        ]);
      });

      it("keeps the draft it holds when the draft sent before it is refused", async () => {
        const answer = deferred<typeof failure>();
        actions.sendEmailAction.mockReturnValueOnce(answer.promise);
        const { store } = openDraftConversation(MessagingProvider.google);
        const sending = store.sendDraft(coldDraft(MessagingProvider.google));
        store.onChange("subject", "Next subject");
        const saving = typeAndSave(store, "Second email");
        store.onChange("body", "Second email, said better");
        await saving;
        answer.resolve(failure);
        await sending;

        await store.saveDraft();

        expect(savedInto()).toEqual([
          [ACCOUNT_ID, "Second email"],
          [OWN_DRAFT_THREAD_ID, "Second email, said better"],
        ]);
      });

      it("keeps a refused one on the page on which it was written", async () => {
        const { detail, store } = await firstEmailSent();
        actions.sendEmailAction.mockResolvedValueOnce(failure);
        store.onChange("subject", "Next subject");
        const saving = typeAndSave(store, "Second email");
        store.onChange("body", "Second email, said better");
        await saving;

        await store.send();

        expect(detail.messages.at(-1)).toMatchObject({ id: DRAFT_ID, bodyText: "Second email, said better" });
        expect(detail.messageStatus[DRAFT_ID]).toBe("failed");
      });
    });
  });
});

describe("ThreadComposeStore text of a chat message that was not sent", () => {
  const BACK = "Inbox.compose.textRestored";
  const KEPT = "Inbox.compose.textKept";
  const refusal = (code?: string, retryable = false) => ({
    ok: false as const,
    error: { errors: ["Synthetic refusal"] },
    ...(code ? { code } : {}),
    ...(retryable ? { retryable } : {}),
  });
  const proof = { name: "proof.txt", size: 5 } as File;

  beforeEach(() => {
    vi.clearAllMocks();
    for (const action of Object.values(actions)) action.mockReset();
    attachmentInputs.toAttachmentInput.mockReset().mockResolvedValue({});
  });

  function sendChat(answer: Promise<unknown>) {
    const harness = makeHarness();
    actions.sendChatMessageAction.mockReturnValueOnce(answer);
    harness.store.initialize({
      provider: MessagingProvider.linkedin,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });
    harness.store.onChange("body", "Chat message");
    harness.store.addAttachments([proof]);
    const sending = harness.store.send();
    return { ...harness, sending, messageId: harness.store.getPendingMessages(THREAD_ID)[0].id };
  }

  it.each([
    ["an answer without a code", refusal()],
    ["a refusal by the provider", refusal("unipileProviderRejected")],
    ["a rate limit", refusal("unipileRateLimit", true)],
  ])("is back in the empty field after %s", async (_label, result) => {
    const answer = deferred<typeof result>();
    const { detail, messageId, sending, store } = sendChat(answer.promise);
    const asked = store.cursorVersion;
    expect(store.form.body).toBe("");

    answer.resolve(result);
    await sending;

    expect(store.form).toMatchObject({ threadId: THREAD_ID, body: "Chat message", recipients: [RECIPIENT] });
    expect(store.attachments).toEqual([proof]);
    expect(store.cursorVersion).toBe(asked + 1);
    expect(store.getDeliveryStatus(messageId)).toBeUndefined();
    expect(store.pendingAttachments).toEqual({});
    expect(detail.messages).toEqual([]);
    expect(toast.dismiss).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^send:${messageId}:`)));
    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
      result.error,
      expect.objectContaining({ action: undefined, description: BACK, duration: Infinity }),
    );
  });

  it("goes out once more from the field and takes the notice along", async () => {
    const { sending, store } = sendChat(Promise.resolve(refusal("unipileRateLimit", true)));
    await sending;
    const notice = vi.mocked(toastZodErrorTree).mock.calls[0][1]?.id;
    actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });

    await store.send();

    expect(toast.dismiss).toHaveBeenCalledWith(notice);
    expect(actions.sendChatMessageAction).toHaveBeenCalledTimes(2);
    expect(actions.sendChatMessageAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ threadId: THREAD_ID, text: "Chat message" }),
    );
    expect(store.form.body).toBe("");
  });

  const DRAFT_CONVERSATION = {
    replyThreadId: DRAFT_THREAD_ID,
    provider: MessagingProvider.linkedin,
    connectedAccountId: ACCOUNT_ID,
    recipients: [{ identifier: RECIPIENT, displayName: null }],
    draftThreadId: DRAFT_THREAD_ID,
  };
  const nextPages = [
    {
      label: "another conversation",
      open: (store: ThreadComposeStore) =>
        store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID }),
    },
    {
      label: "a conversation that holds only a draft",
      open: (store: ThreadComposeStore) => store.initializeNewThread(DRAFT_CONVERSATION),
    },
  ];
  const lastNoticeId = () => vi.mocked(toastZodErrorTree).mock.calls.at(-1)?.[1]?.id;

  it.each(nextPages)("waits in its own conversation when $label opens right after it came back", async ({ open }) => {
    const result = refusal("unipileProviderRejected");
    const { sending, store } = sendChat(Promise.resolve(result));
    await sending;
    const notice = lastNoticeId();
    store.onChange("body", "Chat message, changed");

    open(store);

    expect(store.form.body).toBe("");
    expect(store.attachments).toEqual([]);
    expect(store.hasUnsavedChanges).toBe(false);
    const [kept, ...others] = store.getPendingMessages(THREAD_ID);
    expect(others).toEqual([]);
    expect(kept).toMatchObject({ bodyText: "Chat message, changed", isDraft: false });
    expect(store.pendingAttachments).toEqual({ [kept.id]: [proof] });
    expect(store.getDeliveryStatus(kept.id)).toBe("failed");
    expect(store.canEditRefused(kept.id)).toBe(true);
    expect(toast.dismiss).toHaveBeenCalledWith(notice);
    expect(toastZodErrorTree).toHaveBeenCalledTimes(2);
    expect(toastZodErrorTree).toHaveBeenLastCalledWith(
      result.error,
      expect.objectContaining({ action: undefined, description: KEPT, duration: Infinity }),
    );
  });

  it("keeps saying that it was not sent until somebody takes it up again", async () => {
    const { sending, store } = sendChat(Promise.resolve(refusal()));
    await sending;
    nextPages[0].open(store);
    const notice = lastNoticeId();
    const [kept] = store.getPendingMessages(THREAD_ID);

    nextPages[1].open(store);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    expect(toast.dismiss).not.toHaveBeenCalledWith(notice);

    store.editRefused(kept.id);
    expect(toast.dismiss).toHaveBeenCalledWith(notice);
    expect(store.form).toMatchObject({ threadId: THREAD_ID, body: "Chat message" });
    expect(store.attachments).toEqual([proof]);
    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
  });

  it.each(nextPages)("is gone when somebody has agreed to lose it and $label opens", async ({ open }) => {
    const { sending, store } = sendChat(Promise.resolve(refusal()));
    await sending;
    const guard = new NavigationGuardController();
    guard.register(store);

    expect(guard.tryNavigate(() => open(store))).toBe(false);
    guard.confirm();

    expect(store.form.body).toBe("");
    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
    expect(toast.dismiss).toHaveBeenCalledWith(lastNoticeId());
    expect(toastZodErrorTree).toHaveBeenCalledOnce();
  });

  it.each([
    {
      label: "was sent after all",
      settle: (store: ThreadComposeStore) => {
        actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });
        return store.send();
      },
    },
    {
      label: "was saved as a draft",
      settle: (store: ThreadComposeStore) => {
        actions.saveDraftAction.mockResolvedValueOnce({
          ok: true,
          data: message({ provider: MessagingProvider.linkedin, bodyText: "Chat message" }),
        });
        store.removeAttachment(0);
        return store.saveDraft();
      },
    },
  ])("is not offered a second time when it $label before another conversation opens", async ({ settle }) => {
    const { sending, store } = sendChat(Promise.resolve(refusal()));
    await sending;
    await settle(store);
    store.onChange("body", "Typed later");

    nextPages[0].open(store);

    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
    expect(toastZodErrorTree).toHaveBeenCalledOnce();
  });

  it("waits above the field when somebody opens a saved draft in its place", async () => {
    const { detail, sending, store } = sendChat(Promise.resolve(refusal()));
    await sending;

    store.loadDraft(message({ provider: MessagingProvider.linkedin }));

    expect(store.form.body).toBe("Prepared reply");
    expect(detail.messages).toEqual([expect.objectContaining({ bodyText: "Chat message" })]);
    expect(store.canEditRefused(detail.messages[0].id)).toBe(true);
  });

  it("stays in the field on the way to the conversation that an earlier message has started", async () => {
    const { store } = makeHarness();
    actions.startChatAction.mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    actions.sendChatMessageAction.mockResolvedValueOnce(refusal());
    store.initializeNewThread({ ...DRAFT_CONVERSATION, onSent: () => true });
    for (const text of ["First message", "Second message"]) {
      store.onChange("body", text);
      await store.send();
    }

    store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });

    expect(store.form).toMatchObject({ threadId: OTHER_THREAD_ID, body: "Second message" });
    expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([]);
    expect(toast.dismiss).not.toHaveBeenCalledWith(lastNoticeId());

    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID });

    expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([
      expect.objectContaining({ bodyText: "Second message" }),
    ]);
  });

  describe("after its page has moved to the conversation that an earlier message has started", () => {
    async function refuseSecondMessage(
      meanwhile: (store: ThreadComposeStore) => void = () => undefined,
      result = refusal("unipileProviderRejected"),
      prepare: (store: ThreadComposeStore) => void = () => undefined,
    ) {
      const answer = deferred<ReturnType<typeof refusal>>();
      const { store } = makeHarness();
      actions.startChatAction
        .mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) })
        .mockReturnValueOnce(answer.promise);
      actions.sendChatMessageAction.mockReturnValueOnce(answer.promise);
      store.initializeNewThread({ ...DRAFT_CONVERSATION, onSent: () => true });
      store.onChange("body", "First message");
      const first = store.send();
      prepare(store);
      store.onChange("body", "Second message");
      store.addAttachments([proof]);
      const second = store.send();
      await first;
      store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
      meanwhile(store);
      answer.resolve(result);
      await second;
      return store;
    }

    it("comes back into the field there and goes out from it to the same conversation", async () => {
      const store = await refuseSecondMessage();

      expect(store.form).toMatchObject({ threadId: OTHER_THREAD_ID, body: "Second message" });
      expect(store.attachments).toEqual([proof]);
      expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([]);
      expect(toastZodErrorTree).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ description: BACK }),
      );

      actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });
      await store.send();
      expect(actions.sendChatMessageAction).toHaveBeenLastCalledWith(
        expect.objectContaining({ threadId: OTHER_THREAD_ID, text: "Second message" }),
      );
      expect(actions.startChatAction).toHaveBeenCalledOnce();
      expect(store.form.body).toBe("");
    });

    it.each([
      {
        label: "something else is written in it",
        meanwhile: (store: ThreadComposeStore) => store.onChange("body", "Third message"),
        body: "Third message",
      },
      {
        label: "it was left and opened again",
        meanwhile: (store: ThreadComposeStore) => {
          for (const threadId of [THREAD_ID, OTHER_THREAD_ID])
            store.initialize({ provider: MessagingProvider.linkedin, threadId });
          store.expand();
        },
        body: "",
      },
      {
        label: "another one is open",
        meanwhile: (store: ThreadComposeStore) => {
          store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID });
          store.expand();
        },
        body: "",
      },
    ])("waits in that conversation when $label", async ({ meanwhile, body }) => {
      const store = await refuseSecondMessage(meanwhile);

      expect(store.form.body).toBe(body);
      const [kept] = store.getPendingMessages(OTHER_THREAD_ID);
      expect(kept).toMatchObject({ bodyText: "Second message" });
      expect(store.canEditRefused(kept.id)).toBe(true);
    });

    it.each([
      {
        label: "an InMail",
        prepare: (store: ThreadComposeStore) => {
          store.onChange("linkedinProduct", "sales_navigator");
          store.onChange("subject", "Second subject");
        },
      },
      {
        label: "a changed draft",
        prepare: (store: ThreadComposeStore) =>
          store.loadDraft(message({ provider: MessagingProvider.linkedin, messagingThreadId: DRAFT_THREAD_ID })),
      },
    ])("waits where it was written, and not in the field there, when it was $label", async ({ prepare }) => {
      const store = await refuseSecondMessage(undefined, undefined, prepare);

      expect(store.form).toMatchObject({ threadId: OTHER_THREAD_ID, body: "", linkedinProduct: "classic" });
      expect(store.editingDraftId).toBeNull();
      const [kept] = store.getPendingMessages(DRAFT_THREAD_ID);
      expect(kept).toMatchObject({ bodyText: "Second message" });
      expect(store.canEditRefused(kept.id)).toBe(true);
    });

    it("never comes back into the field when it may have gone out", async () => {
      const store = await refuseSecondMessage(undefined, refusal("unipileSendOutcomeUnknown"));

      expect(store.form.body).toBe("");
      expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([
        expect.objectContaining({ bodyText: "Second message" }),
      ]);
    });
  });

  async function sendChangedDraft() {
    const draft = message({ provider: MessagingProvider.linkedin });
    const result = refusal("draftChanged");
    actions.sendChatMessageAction.mockResolvedValueOnce(result);
    const { store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    await store.send();
    expect(store.draftConflict).toBe(true);
    expect(toastZodErrorTree).not.toHaveBeenCalled();
    return { draft, result, store };
  }

  it("is given up when somebody chooses the latest version of its draft", async () => {
    const { draft, store } = await sendChangedDraft();
    actions.getMessagingThreadAction.mockResolvedValueOnce(threadDetail([{ ...draft, bodyText: "Latest version" }]));

    await store.resolveDraftConflict("latest");

    expect(store.form.body).toBe("Latest version");
    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
  });

  it("says that a changed draft was not sent when its page is left before a version was chosen", async () => {
    const { result, store } = await sendChangedDraft();

    nextPages[0].open(store);

    const [kept] = store.getPendingMessages(THREAD_ID);
    expect(kept).toMatchObject({ bodyText: "Prepared reply" });
    expect(kept.id).not.toBe(DRAFT_ID);
    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
      result.error,
      expect.objectContaining({ description: KEPT }),
    );
  });

  it("is back in the field when one of its files cannot be read", async () => {
    const unreadable = new Error("Synthetic unreadable file");
    attachmentInputs.toAttachmentInput.mockRejectedValueOnce(unreadable);
    const { sending, store } = sendChat(Promise.resolve({ ok: true, data: sentResult(null) }));

    await sending;

    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
    expect(store.form.body).toBe("Chat message");
    expect(store.attachments).toEqual([proof]);
    expect(errors.reportApplicationError).toHaveBeenCalledExactlyOnceWith(
      unreadable,
      expect.objectContaining({ action: undefined, description: BACK }),
    );

    nextPages[0].open(store);

    expect(errors.reportApplicationError).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "ErrorCard.unexpectedError",
      expect.objectContaining({ description: KEPT }),
    );
  });

  const waysToGoOn = [
    { label: "has written on", goOn: (store: ThreadComposeStore) => store.onChange("body", "Next message") },
    { label: "has added a file", goOn: (store: ThreadComposeStore) => store.addAttachments([proof]) },
    {
      label: "has emptied a draft",
      goOn: (store: ThreadComposeStore) => {
        store.loadDraft(message({ provider: MessagingProvider.linkedin }));
        store.onChange("body", "");
      },
    },
    {
      label: "is in another conversation",
      goOn: (store: ThreadComposeStore) =>
        store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID }),
    },
    { label: "has left the page", goOn: (store: ThreadComposeStore) => store.collapse() },
  ];

  async function refuseAfter(goOn: (store: ThreadComposeStore) => void, result: ReturnType<typeof refusal>) {
    const answer = deferred<typeof result>();
    const harness = sendChat(answer.promise);
    const { sending, store } = harness;
    goOn(store);
    const left = { form: { ...store.form }, files: [...store.attachments], draft: store.editingDraftId };
    answer.resolve(result);
    await sending;
    expect({ form: store.form, files: store.attachments, draft: store.editingDraftId }).toEqual(left);
    return harness;
  }

  it.each(waysToGoOn)(
    "stays with the failed message, ready to be tried again, when somebody $label",
    async ({ goOn }) => {
      const result = refusal("unipileRateLimit", true);

      const { messageId, store } = await refuseAfter(goOn, result);

      expect(store.getDeliveryStatus(messageId)).toBe("failed");
      expect(store.canRetry(messageId)).toBe(true);
      expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
        result.error,
        expect.objectContaining({
          action: expect.objectContaining({ label: "Inbox.compose.retry" }),
          description: undefined,
        }),
      );
    },
  );

  it.each(waysToGoOn)(
    "stays with the failed message, ready to be edited, when trying again is of no use and somebody $label",
    async ({ goOn }) => {
      const result = refusal("unipileProviderRejected");

      const { store } = await refuseAfter(goOn, result);

      const [kept, ...others] = store.getPendingMessages(THREAD_ID);
      expect(others).toEqual([]);
      expect(kept).toMatchObject({ bodyText: "Chat message" });
      expect(store.canRetry(kept.id)).toBe(false);
      expect(store.canEditRefused(kept.id)).toBe(true);
      expect(store.pendingAttachments).toEqual({ [kept.id]: [proof] });
      expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
        result.error,
        expect.objectContaining({ action: undefined, description: KEPT, duration: Infinity }),
      );
    },
  );

  it.each([
    ["the provider gave no clear answer", () => Promise.resolve(refusal("unipileSendOutcomeUnknown"))],
    ["the provider took too long", () => Promise.resolve(refusal("unipileRequestTimeout"))],
    ["the connection broke", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("does not come back when the message may have been sent because %s", async (_label, answer) => {
    const { messageId, sending, store } = sendChat(answer());

    await sending;

    expect(store.form.body).toBe("");
    expect(store.attachments).toEqual([]);
    expect(store.getDeliveryStatus(messageId)).toBe("failed");
    expect(store.canRetry(messageId)).toBe(false);
    const notices = [...vi.mocked(toastZodErrorTree).mock.calls, ...errors.reportApplicationError.mock.calls];
    expect(notices).toEqual([[expect.anything(), expect.not.objectContaining({ description: BACK })]]);
  });

  it("brings the draft it came from back too, which is then used up by the next try", async () => {
    const draft = message({ provider: MessagingProvider.linkedin });
    actions.sendChatMessageAction
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const { detail, store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);

    await store.send();
    expect(store.form.body).toBe("Prepared reply");
    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(detail.messages).toEqual([]);
    await store.send();

    expect(actions.sendChatMessageAction).toHaveBeenCalledTimes(2);
    for (const [sent] of actions.sendChatMessageAction.mock.calls)
      expect(sent).toMatchObject({ draftMessageId: DRAFT_ID, draftRevision: DRAFT_REVISION });
  });

  it("brings everything back that the first message of a new chat was sent with", async () => {
    const draft = message({ provider: MessagingProvider.linkedin, messagingThreadId: DRAFT_THREAD_ID });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.linkedin,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);
    const inmail = { linkedinProduct: "recruiter", subject: "Synthetic subject", inmailSignature: "Signature" };
    for (const [field, value] of Object.entries(inmail)) store.onChange(field, value);
    actions.startChatAction.mockResolvedValueOnce(refusal("linkedinInboxUnavailable"));

    await store.send();

    expect(store.form).toMatchObject({ body: "Prepared reply", ...inmail });
    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: DRAFT_THREAD_ID });
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);
  });

  function pressEdit() {
    const options = vi.mocked(toastZodErrorTree).mock.calls.at(-1)?.[1];
    const action = options?.action as { label: string; onClick: (event: ReactMouseEvent) => void };
    const preventDefault = vi.fn();
    action.onClick({ preventDefault } as unknown as ReactMouseEvent);
    return { id: options?.id, preventDefault };
  }

  describe("written on a record, so without a conversation to wait in", () => {
    const REFUSED = refusal("unipileProviderRejected");
    const EDIT = "Inbox.compose.draftEdit";
    const KEPT_HERE = "Inbox.compose.textKeptHere";

    async function sendFromRecord(opens: boolean, provider: MessagingProvider = MessagingProvider.linkedin) {
      const onRestore = vi.fn(() => opens);
      const harness = makeHarness();
      harness.store.initializeNewThread({
        sourceContextKey: "record:1",
        provider,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
        onDone: () => harness.store.collapse(),
        onRestore,
      });
      harness.store.onChange("subject", "Synthetic subject");
      harness.store.onChange("body", "First message");
      harness.store.addAttachments([proof]);
      const action = provider === MessagingProvider.google ? actions.sendEmailAction : actions.startChatAction;
      action.mockResolvedValue(REFUSED);
      await harness.store.send();
      return { ...harness, onRestore };
    }

    it("opens on the record again while its page still shows it", async () => {
      const { onRestore, store } = await sendFromRecord(true);

      expect(onRestore).toHaveBeenCalledOnce();
      expect(store.form.body).toBe("First message");
      expect(store.sourceContextKey).toBe("record:1");
      expect(store.isDetachedNewThread).toBe(false);
      expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
        REFUSED.error,
        expect.objectContaining({ action: undefined, description: BACK }),
      );
    });

    it.each([MessagingProvider.linkedin, MessagingProvider.google])(
      "opens in a sheet from its notice once the record has moved on (%s)",
      async (provider) => {
        const { store } = await sendFromRecord(false, provider);
        expect(store.form.body).toBe("");
        expect(store.isDetachedNewThread).toBe(false);
        expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
          REFUSED.error,
          expect.objectContaining({
            action: expect.objectContaining({ label: EDIT }),
            closeButton: false,
            description: KEPT_HERE,
            dismissible: false,
            duration: Infinity,
          }),
        );

        const { id, preventDefault } = pressEdit();

        expect(preventDefault).toHaveBeenCalledOnce();
        expect(toast.dismiss).toHaveBeenCalledWith(id);
        expect(store.isDetachedNewThread).toBe(true);
        expect(store.sourceContextKey).toBe("record:1");
        expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID });
        expect(store.form).toMatchObject({
          provider,
          recipients: [RECIPIENT],
          subject: "Synthetic subject",
          body: "First message",
        });
        expect(store.attachments).toEqual([proof]);
        expect(store.getPendingMessages("")).toEqual([]);
      },
    );

    it("opens once when somebody presses twice", async () => {
      const { guard, store } = await sendFromRecord(false);
      guard.register(store);

      pressEdit();
      pressEdit();

      expect(guard.isPending).toBe(false);
      expect(store.form.body).toBe("First message");
    });

    it("stays in reach when it is refused once more from the sheet", async () => {
      const { store } = await sendFromRecord(false);
      pressEdit();
      store.onChange("body", "First message, changed");

      await store.send();

      expect(store.form.body).toBe("");
      expect(store.isDetachedNewThread).toBe(false);
      pressEdit();
      expect(store.form.body).toBe("First message, changed");
      expect(store.isDetachedNewThread).toBe(true);
    });

    it("stays in reach when somebody starts a message on another record", async () => {
      const { store } = await sendFromRecord(true);

      store.initializeNewThread({
        sourceContextKey: "record:2",
        provider: MessagingProvider.linkedin,
        connectedAccountId: OTHER_ACCOUNT_ID,
        recipients: [{ identifier: "other@example.com", displayName: null }],
      });
      expect(store.form.body).toBe("");
      pressEdit();

      expect(store.form).toMatchObject({ recipients: [RECIPIENT], body: "First message" });
      expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID });
      expect(store.isDetachedNewThread).toBe(true);
    });

    it("asks before it takes the place of something that is being written", async () => {
      const { guard, store } = await sendFromRecord(false);
      store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
      guard.register(store);
      store.onChange("body", "Something else");

      const { id } = pressEdit();

      expect(guard.isPending).toBe(true);
      expect(store.form.body).toBe("Something else");
      expect(toast.dismiss).not.toHaveBeenCalledWith(id);
      guard.confirm();
      expect(store.form.body).toBe("First message");
      expect(toast.dismiss).toHaveBeenCalledWith(id);
    });

    it.each([
      ["while only its notice is there", false],
      ["while it is back in its field", true],
    ])("waits for whoever wrote it when somebody else signs in %s", async (_, opens) => {
      const { store } = await sendFromRecord(opens);
      const { userStore } = store.rootStore;
      const author = userStore.user;
      userStore.user = { id: "other-actor" } as typeof author;
      store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });

      pressEdit();
      expect(store.newThreadTarget).toBeNull();
      expect(store.form.body).toBe("");

      userStore.user = author;
      pressEdit();
      expect(store.form.body).toBe("First message");
      expect(store.isDetachedNewThread).toBe(true);
    });
  });

  it("can be edited in its conversation only by whoever wrote it", async () => {
    const { store } = await refuseAfter(
      (current) => current.onChange("body", "Next message"),
      refusal("unipileProviderRejected"),
    );
    const [kept] = store.getPendingMessages(THREAD_ID);
    store.rootStore.userStore.user = { id: "other-actor" } as typeof store.rootStore.userStore.user;

    expect(store.canEditRefused(kept.id)).toBe(false);
    store.editRefused(kept.id);

    expect(store.form.body).toBe("Next message");
    expect(store.getPendingMessages(THREAD_ID)).toEqual([kept]);
  });

  it("goes back to its saved draft when somebody edits it after leaving, so that it cannot go out twice", async () => {
    const draft = message({ provider: MessagingProvider.linkedin });
    actions.sendChatMessageAction.mockResolvedValue(refusal("unipileProviderRejected"));
    const { detail, store } = makeHarness([draft]);
    const openConversation = () =>
      store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    openConversation();
    store.loadDraft(draft);
    await store.send();
    store.onChange("body", "Prepared reply, changed");
    nextPages[0].open(store);
    openConversation();
    expect(store.getPendingMessages(THREAD_ID)).toEqual([
      expect.objectContaining({ id: DRAFT_ID, bodyText: "Prepared reply, changed", isDraft: false }),
    ]);
    expect(store.canEditRefused(DRAFT_ID)).toBe(true);

    store.editRefused(DRAFT_ID);
    await store.send();

    expect(actions.sendChatMessageAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        text: "Prepared reply, changed",
        draftMessageId: DRAFT_ID,
        draftRevision: DRAFT_REVISION,
      }),
    );
    expect(detail.messages.filter(({ id }) => id === DRAFT_ID)).toEqual([]);
  });

  it.each([
    { code: "draftRecipientsChanged", place: "in the place of its draft", draftId: DRAFT_ID },
    { code: "draftSendInProgress", place: "in the place of its draft", draftId: DRAFT_ID },
    { code: "draftSendOutcomeUnknown", place: "in the place of its draft", draftId: DRAFT_ID },
    { code: "draftChanged", place: "beside its draft", draftId: null },
    { code: "draftMessageNotFound", place: "without a draft", draftId: null },
    { code: "draftTargetMismatch", place: "without a draft", draftId: null },
    { code: "draftAlreadySent", place: "without a draft", draftId: null },
  ])("stands $place when somebody has written on before the answer $code", async ({ code, draftId }) => {
    const answer = deferred<ReturnType<typeof refusal>>();
    actions.sendChatMessageAction.mockReturnValueOnce(answer.promise);
    const draft = message({ provider: MessagingProvider.linkedin });
    const { store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    const sending = store.send();
    store.onChange("body", "Next message");
    answer.resolve(refusal(code));
    await sending;

    expect(store.form.body).toBe("Next message");
    const [kept, ...others] = store.getPendingMessages(THREAD_ID);
    expect(others).toEqual([]);
    expect(kept).toMatchObject({ bodyText: "Prepared reply", isDraft: false });
    expect(kept.id === DRAFT_ID).toBe(draftId === DRAFT_ID);
    store.editRefused(kept.id);
    expect(store.form.body).toBe("Prepared reply");
    expect(store.editingDraftId).toBe(draftId);
  });

  it.each(
    ["draftMessageNotFound", "draftTargetMismatch", "draftAlreadySent"].flatMap((code) => [
      { code, left: "before" },
      { code, left: "after" },
    ]),
  )(
    "opens in a sheet when its conversation held only a lost draft and somebody left $left the answer $code",
    async ({ code, left }) => {
      const answer = deferred<ReturnType<typeof refusal>>();
      actions.startChatAction.mockReturnValueOnce(answer.promise);
      const draft = message({ provider: MessagingProvider.linkedin, messagingThreadId: DRAFT_THREAD_ID });
      const { guard, store } = makeHarness([draft]);
      guard.register(store);
      nextPages[1].open(store);
      store.loadDraft(draft);
      const sending = store.send();
      if (left === "before") nextPages[0].open(store);
      answer.resolve(refusal(code));
      await sending;
      if (left === "after") nextPages[0].open(store);
      expect(store.form.body).toBe("");
      expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);

      pressEdit();

      expect(store.isDetachedNewThread).toBe(true);
      expect(store.form).toMatchObject({ body: "Prepared reply", recipients: [RECIPIENT] });
      expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: undefined });
      expect(store.editingDraftId).toBeNull();
      guard.tryNavigate(vi.fn());
      guard.confirm();
      expect(store.newThreadTarget).toBeNull();
    },
  );

  describe("in a conversation that is gone because its only draft was lost", () => {
    async function openLostConversation(loseDraft: (store: ThreadComposeStore) => Promise<void>) {
      const draft = message({ provider: MessagingProvider.linkedin, messagingThreadId: DRAFT_THREAD_ID });
      const { store } = makeHarness([draft]);
      nextPages[1].open(store);
      store.loadDraft(draft);
      await loseDraft(store);
      expect(store.form.body).toBe("Prepared reply");
      expect(store.newThreadTarget?.draftThreadId).toBeUndefined();
      return store;
    }

    async function loseWhileSending(store: ThreadComposeStore) {
      actions.startChatAction.mockResolvedValueOnce(refusal("draftMessageNotFound"));
      await store.send();
    }

    function expectInSheet(store: ThreadComposeStore) {
      expect(store.form.body).toBe("");
      expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);
      pressEdit();
      expect(store.isDetachedNewThread).toBe(true);
      expect(store.form).toMatchObject({ body: "Prepared reply", recipients: [RECIPIENT] });
    }

    it.each(["before", "after"])(
      "opens in a sheet when it is refused once more and somebody left %s that answer",
      async (left) => {
        const store = await openLostConversation(loseWhileSending);
        const answer = deferred<ReturnType<typeof refusal>>();
        actions.startChatAction.mockReturnValueOnce(answer.promise);
        const sending = store.send();
        if (left === "before") nextPages[0].open(store);
        answer.resolve(refusal("unipileProviderRejected"));
        await sending;
        if (left === "after") nextPages[0].open(store);

        expectInSheet(store);
      },
    );

    it("opens in a sheet when the draft was found to be gone while it was saved", async () => {
      const store = await openLostConversation(async (current) => {
        actions.startChatAction.mockResolvedValueOnce(refusal("unipileProviderRejected"));
        await current.send();
        actions.saveDraftAction.mockResolvedValueOnce(refusal("threadNotFound"));
        await current.saveDraft();
      });
      nextPages[0].open(store);

      expectInSheet(store);
    });
  });

  describe("in a conversation that is gone because its only draft was sent", () => {
    function openDraft(provider: MessagingProvider) {
      const draft = message({ provider, messagingThreadId: DRAFT_THREAD_ID });
      const harness = makeHarness([draft]);
      Object.assign(harness.detail.thread, { id: DRAFT_THREAD_ID, unipileThreadId: "draft_synthetic" });
      harness.store.initializeNewThread({ ...DRAFT_CONVERSATION, provider, onSent: () => true });
      return { ...harness, draft };
    }

    function expectOfferedInSheet(store: ThreadComposeStore, form: Record<string, unknown>) {
      expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);
      pressEdit();
      expect(store.isDetachedNewThread).toBe(true);
      expect(store.form).toMatchObject({ ...form, recipients: [RECIPIENT] });
      expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: undefined });
    }

    it("offers an InMail that is refused after that in a sheet", async () => {
      const answer = deferred<ReturnType<typeof refusal>>();
      actions.startChatAction
        .mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) })
        .mockReturnValueOnce(answer.promise);
      const { draft, store } = openDraft(MessagingProvider.linkedin);
      const first = store.sendDraft(draft);
      const inmail = { body: "Second message", linkedinProduct: "sales_navigator", subject: "Second subject" };
      for (const [field, value] of Object.entries(inmail)) store.onChange(field, value);
      const second = store.send();
      await first;
      store.initialize({ provider: MessagingProvider.linkedin, threadId: OTHER_THREAD_ID });
      answer.resolve(refusal("unipileProviderRejected"));
      await second;

      expect(store.form.body).toBe("");
      expectOfferedInSheet(store, inmail);
    });

    it.each([
      { label: "as it was saved", edit: false },
      { label: "with changes", edit: true },
    ])("offers an email that was refused before that in a sheet when the draft went out $label", async ({ edit }) => {
      actions.sendEmailAction
        .mockResolvedValueOnce(refusal("unipileProviderRejected"))
        .mockResolvedValueOnce({ ok: true, data: { ...sentResult(null), threadId: OTHER_THREAD_ID } });
      const { detail, draft, store } = openDraft(MessagingProvider.google);
      const email = { body: "Second email", subject: "Second subject" };
      for (const [field, value] of Object.entries(email)) store.onChange(field, value);
      await store.send();
      const [kept] = store.getPendingMessages(DRAFT_THREAD_ID);
      const notice = lastNoticeId();

      if (edit) store.loadDraft(draft);
      await (edit ? store.send() : store.sendDraft(draft));

      expect(detail.messages.map((entry) => entry.id)).not.toContain(kept.id);
      expect(toast.dismiss).toHaveBeenCalledWith(notice);
      expectOfferedInSheet(store, email);
    });
  });

  it("waits in the started conversation also after the draft that lay there was sent", async () => {
    const answer = deferred<ReturnType<typeof refusal>>();
    actions.startChatAction.mockResolvedValueOnce({ ok: true, data: chatStarted(OTHER_THREAD_ID) });
    actions.sendChatMessageAction
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) })
      .mockReturnValueOnce(answer.promise);
    const { store } = makeHarness();
    store.initializeNewThread(DRAFT_CONVERSATION);
    store.onChange("body", "First message");
    await store.send();
    store.loadDraft(message({ provider: MessagingProvider.linkedin, messagingThreadId: OTHER_THREAD_ID }));
    await store.send();

    store.onChange("body", "Third message");
    const sending = store.send();
    store.onChange("body", "Fourth message");
    answer.resolve(refusal("unipileProviderRejected"));
    await sending;

    expect(store.getPendingMessages(OTHER_THREAD_ID)).toEqual([expect.objectContaining({ bodyText: "Third message" })]);
  });

  it.each([
    {
      label: "with the files of its draft",
      code: "unipileProviderRejected",
      files: [DRAFT_FILE],
      sent: { draftMessageId: DRAFT_ID, fileIds: [DRAFT_FILE.fileId] },
    },
    { label: "without the files of a draft that has changed", code: "draftChanged", files: [], sent: {} },
    { label: "without the files of a draft that is gone", code: "draftMessageNotFound", files: [], sent: {} },
  ])("is kept as a mail $label and goes out like that", async ({ code, files, sent }) => {
    const answer = deferred<ReturnType<typeof refusal>>();
    actions.sendEmailAction
      .mockReturnValueOnce(answer.promise)
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const draft = message({ provider: MessagingProvider.google, attachmentsMeta: [DRAFT_FILE] });
    const { store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    const sending = store.send();
    store.onChange("body", "Something else");
    answer.resolve(refusal(code));
    await sending;
    const [kept] = store.getPendingMessages(THREAD_ID);
    expect(kept.attachmentsMeta).toEqual(files);

    store.editRefused(kept.id);
    expect(store.draftFiles).toEqual(files);
    await store.send();

    const { body, draftMessageId, fileIds } = actions.sendEmailAction.mock.lastCall?.[0] ?? {};
    expect({ body, draftMessageId, fileIds }).toEqual({ body: "Prepared reply", ...sent });
  });

  describe("beside another one that somebody edits in the same conversation", () => {
    async function keepFirst() {
      const harness = await refuseAfter(
        (store) => store.onChange("body", "Second message"),
        refusal("unipileProviderRejected"),
      );
      return { ...harness, first: harness.store.getPendingMessages(THREAD_ID)[0] };
    }

    it("goes from the field back into the conversation", async () => {
      const { first, store } = await keepFirst();
      actions.sendChatMessageAction.mockResolvedValueOnce(refusal("unipileProviderRejected"));
      await store.send();
      expect(store.form.body).toBe("Second message");

      store.editRefused(first.id);

      expect(store.form.body).toBe("Chat message");
      expect(store.getPendingMessages(THREAD_ID)).toEqual([expect.objectContaining({ bodyText: "Second message" })]);
    });

    it("stays in the field while it is being saved", async () => {
      const { first, store } = await keepFirst();
      const saved = deferred<{ ok: true; data: MessagingMessageDto }>();
      actions.saveDraftAction.mockReturnValueOnce(saved.promise);
      const saving = store.saveDraft();

      store.editRefused(first.id);

      expect(store.form.body).toBe("Second message");
      expect(store.getPendingMessages(THREAD_ID)).toEqual([first]);
      saved.resolve({ ok: true, data: message({ provider: MessagingProvider.linkedin }) });
      await saving;
    });

    it("takes the question about its changed draft along", async () => {
      const { first, store } = await keepFirst();
      store.loadDraft(message({ provider: MessagingProvider.linkedin }));
      actions.sendChatMessageAction.mockResolvedValueOnce(refusal("draftChanged"));
      await store.send();
      expect(store.draftConflict).toBe(true);

      store.editRefused(first.id);
      expect(store.draftConflict).toBe(false);
      actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });
      await store.send();

      expect(actions.sendChatMessageAction).toHaveBeenLastCalledWith(expect.objectContaining({ text: "Chat message" }));
    });

    it("is in the field when somebody agrees to lose the first one, although that one came from a record", async () => {
      actions.startChatAction.mockResolvedValue(refusal("unipileProviderRejected"));
      const { guard, store } = makeHarness();
      guard.register(store);
      store.initializeNewThread({ ...DRAFT_CONVERSATION, sourceContextKey: "record:1", onRestore: () => false });
      store.onChange("body", "First message");
      await store.send();
      nextPages[1].open(store);
      store.onChange("body", "Second message");
      await store.send();
      nextPages[0].open(store);
      nextPages[1].open(store);
      const [first, second] = store.getPendingMessages(DRAFT_THREAD_ID);
      store.editRefused(first.id);
      expect(store.form.body).toBe("First message");

      guard.tryNavigate(() => store.editRefused(second.id));
      guard.confirm();

      expect(store.form.body).toBe("Second message");
      expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID });
    });
  });

  it("can be edited in its conversation when it was a mail, with everything it was written with", async () => {
    const result = refusal("unipileProviderRejected");
    actions.sendEmailAction.mockResolvedValueOnce(result);
    const { store } = makeHarness();
    const mail = { recipients: [RECIPIENT], cc: ["copy@example.com"], subject: "Re: Synthetic subject" };
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Synthetic subject",
      defaultRecipients: mail.recipients,
      defaultCc: mail.cc,
    });
    store.onChange("body", "Mail text");
    store.addAttachments([proof]);

    await store.send();

    expect(store.isOpen).toBe(false);
    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
      result.error,
      expect.objectContaining({ action: undefined, description: KEPT }),
    );
    const [kept] = store.getPendingMessages(THREAD_ID);
    expect(store.canEditRefused(kept.id)).toBe(true);
    store.editRefused(kept.id);
    expect(store.isOpen).toBe(true);
    expect(store.showCcBcc).toBe(true);
    expect(store.form).toMatchObject({ threadId: THREAD_ID, body: "Mail text", ...mail });
    expect(store.attachments).toEqual([proof]);
  });

  it("is still an InMail when somebody edits it after leaving", async () => {
    const inmail = { linkedinProduct: "recruiter", subject: "Synthetic subject", inmailSignature: "Signature" };
    actions.startChatAction.mockResolvedValue(refusal("unipileProviderRejected"));
    const { store } = makeHarness();
    nextPages[1].open(store);
    store.onChange("body", "First message");
    for (const [field, value] of Object.entries(inmail)) store.onChange(field, value);
    await store.send();
    nextPages[0].open(store);
    nextPages[1].open(store);
    const [kept] = store.getPendingMessages(DRAFT_THREAD_ID);

    store.editRefused(kept.id);
    expect(store.form).toMatchObject({ body: "First message", ...inmail });
    await store.send();

    expect(actions.startChatAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        text: "First message",
        linkedinProduct: "recruiter",
        inmailSubject: "Synthetic subject",
        inmailSignature: "Signature",
      }),
    );
  });

  it("keeps its notice while somebody sends a saved draft of the same conversation", async () => {
    const { sending, store } = sendChat(Promise.resolve(refusal()));
    await sending;
    const notice = lastNoticeId();
    actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });

    await store.sendDraft(message({ provider: MessagingProvider.linkedin }));

    expect(store.form.body).toBe("Chat message");
    expect(toast.dismiss).not.toHaveBeenCalledWith(notice);
  });

  it.each([
    { label: "says so for a refused draft of a chat", provider: MessagingProvider.linkedin, description: BACK },
    { label: "stays quiet for one of an email", provider: MessagingProvider.google, description: undefined },
  ])("$label", async ({ provider, description }) => {
    const draft = message({ provider });
    const action = provider === MessagingProvider.google ? actions.sendEmailAction : actions.sendChatMessageAction;
    const { store } = makeHarness([draft]);
    store.initialize({ provider, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    const result = refusal("draftMessageNotFound");
    action.mockResolvedValueOnce(result);

    await store.send();

    expect(store.form.body).toBe("Prepared reply");
    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
      result.error,
      expect.objectContaining({ action: undefined, description }),
    );
  });
});

describe("ThreadComposeStore sent notices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("never mentions a mailbox sync for a chat message without a recorded copy", async () => {
    actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const { store } = makeHarness();
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Chat message");

    await store.send();

    expect(toast.success).toHaveBeenCalledWith("Inbox.compose.messageSent", expect.anything());
  });

  it.each([
    ["is not recorded yet", null, "Inbox.compose.messageSentPendingSync"],
    ["is recorded", "00000000-0000-4000-8000-000000000007", "Inbox.compose.messageSent"],
  ])("tells whether the sent copy of an email reply %s", async (_label, messageId, notice) => {
    actions.sendEmailAction.mockResolvedValueOnce({
      ok: true,
      data: { ...sentResult(null), messageId, threadId: THREAD_ID },
    });
    const { store } = makeHarness();
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Email reply");

    await store.send();

    expect(toast.success).toHaveBeenCalledWith(notice, expect.anything());
  });

  const sentCopy = (provider: MessagingProvider, messagingThreadId = THREAD_ID) =>
    sentResult(message({ id: SENT_ID, provider, isDraft: false, messagingThreadId }));

  function openOnScreen(initialMessages: MessagingMessageDto[] = []) {
    const harness = makeHarness(initialMessages);
    harness.detail.onScreen = true;
    return harness;
  }

  function openNewChatOnScreen() {
    const harness = openOnScreen();
    harness.detail.thread.id = DRAFT_THREAD_ID;
    harness.detail.thread.unipileThreadId = "draft_synthetic";
    harness.store.initializeNewThread({
      provider: MessagingProvider.linkedin,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    harness.store.onChange("body", "First words");
    return harness;
  }

  it.each([
    { provider: MessagingProvider.google, action: actions.sendEmailAction },
    { provider: MessagingProvider.linkedin, action: actions.sendChatMessageAction },
  ])("leaves the $provider reply in the open conversation to say that it is sent", async ({ provider, action }) => {
    const pending = deferred<{ ok: true; data: SentResult }>();
    action.mockReturnValueOnce(pending.promise);
    const { detail, store } = openOnScreen();
    store.initialize({ provider, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Reply");

    const sending = store.send();
    expect(Object.values(detail.messageStatus)).toEqual(["sending"]);
    expect(detail.announce).toHaveBeenLastCalledWith("Inbox.compose.sendStarted");
    pending.resolve({ ok: true, data: sentCopy(provider) });
    await sending;

    expect(detail.messages.map((entry) => entry.id)).toEqual([SENT_ID]);
    expect(detail.messageStatus).toEqual({});
    expect(detail.announce).toHaveBeenLastCalledWith("Inbox.compose.messageSent");
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("leaves a saved draft that is sent from its open conversation without notices", async () => {
    const draft = message({ provider: MessagingProvider.google });
    actions.sendEmailAction.mockResolvedValueOnce({ ok: true, data: sentCopy(MessagingProvider.google) });
    const { detail, store } = openOnScreen([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });

    await store.sendDraft(draft);

    expect(detail.messages.map((entry) => entry.id)).toEqual([SENT_ID]);
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    { started: OTHER_THREAD_ID, notices: [] },
    { started: null, notices: [["Inbox.compose.messageSent", expect.anything()]] },
  ])("says that a new chat is sent only when no conversation shows it ($started)", async ({ started, notices }) => {
    actions.startChatAction.mockResolvedValueOnce({ ok: true, data: chatStarted(started) });
    const { store } = openNewChatOnScreen();

    await store.send();

    expect(toast.info).not.toHaveBeenCalled();
    expect(vi.mocked(toast.success).mock.calls).toEqual(notices);
  });

  it("says that the message is sent when its conversation was left meanwhile", async () => {
    const pending = deferred<{ ok: true; data: SentResult }>();
    actions.sendChatMessageAction.mockReturnValueOnce(pending.promise);
    const { detail, store } = openOnScreen();
    store.initialize({ provider: MessagingProvider.linkedin, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Reply");

    const sending = store.send();
    detail.onScreen = false;
    pending.resolve({ ok: true, data: sentCopy(MessagingProvider.linkedin) });
    await sending;

    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Inbox.compose.messageSent", expect.anything());
  });

  it.each([
    {
      label: "was sent earlier",
      data: { ...sentCopy(MessagingProvider.google), repeated: true },
      notice: "draftSentEarlier",
    },
    { label: "has no copy yet", data: sentResult(null), notice: "messageSentPendingSync" },
  ])("still says in an open conversation that a message $label", async ({ data, notice }) => {
    const draft = message({ provider: MessagingProvider.google });
    actions.sendEmailAction.mockResolvedValueOnce({ ok: true, data });
    const { store } = openOnScreen([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });

    await store.sendDraft(draft);

    expect(toast.success).toHaveBeenCalledExactlyOnceWith(`Inbox.compose.${notice}`, expect.anything());
  });

  it("takes the notice of a failure away when the message is sent again", async () => {
    vi.mocked(toastZodErrorTree).mockReturnValueOnce(true);
    actions.sendEmailAction
      .mockResolvedValueOnce({ ...failure, retryable: true })
      .mockResolvedValueOnce({ ok: true, data: sentCopy(MessagingProvider.google) });
    const { detail, store } = openOnScreen();
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Reply");
    await store.send();
    expect(detail.announce).toHaveBeenLastCalledWith("");
    const shown = vi.mocked(toastZodErrorTree).mock.lastCall?.[1]?.id;

    await store.retrySend(detail.messages[0].id);

    expect(shown).toBeDefined();
    expect(toast.dismiss).toHaveBeenLastCalledWith(shown);
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("ThreadComposeStore send failures that retrying cannot fix", () => {
  beforeEach(() => vi.clearAllMocks());

  function openSavedDraft() {
    const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
    const harness = makeHarness([draft]);
    harness.detail.thread.id = DRAFT_THREAD_ID;
    harness.detail.thread.unipileThreadId = "draft_synthetic";
    harness.store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    return { ...harness, draft };
  }

  const failedWith = (code: string) => ({ ok: false as const, error: { errors: ["Synthetic failure"] }, code });

  it("offers nothing but the notice after a timeout whose outcome is unknown", async () => {
    const timeout = failedWith("unipileRequestTimeout");
    actions.sendEmailAction.mockResolvedValueOnce(timeout);
    const { draft, store } = openSavedDraft();

    await store.sendDraft(draft);

    expect(toastZodErrorTree).toHaveBeenCalledWith(timeout.error, expect.objectContaining({ action: undefined }));
    expect(store.getDeliveryStatus(DRAFT_ID)).toBe("failed");
    expect(store.canRetry(DRAFT_ID)).toBe(false);
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
  });

  it("shows a draft that was refused for good as a draft again, to be edited in its conversation", async () => {
    const rejected = failedWith("unipileProviderRejected");
    actions.sendEmailAction.mockResolvedValueOnce(rejected);
    const { detail, draft, store } = openSavedDraft();

    await store.sendDraft(draft);

    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(
      rejected.error,
      expect.objectContaining({ action: undefined, duration: Infinity }),
    );
    expect(detail.messages).toEqual([draft]);
    expect(detail.messageStatus).toEqual({});
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();

    store.loadDraft(draft);
    store.onChange("body", "Edited reply");
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, data: { ...draft, bodyText: "Edited reply" } });
    await store.saveDraft();
    expect(actions.saveDraftAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threadId: DRAFT_THREAD_ID, body: "Edited reply" }),
    );
  });

  it("leaves the other conversation alone when a draft is refused for good after somebody went on", async () => {
    const pending = deferred<ReturnType<typeof failedWith>>();
    actions.sendEmailAction.mockReturnValueOnce(pending.promise);
    const { detail, draft, store } = openSavedDraft();
    const sending = store.sendDraft(draft);
    detail.thread.id = OTHER_THREAD_ID;
    detail.messages = [];
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: "next@example.com", displayName: null }],
    });

    pending.resolve(failedWith("unipileProviderRejected"));
    await sending;

    expect(detail.messages).toEqual([]);
    expect(store.newThreadTarget?.draftThreadId).toBeUndefined();
    expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual([]);
    expect(toastZodErrorTree).toHaveBeenCalledOnce();
  });

  it("takes the notice away once the refused draft is sent again", async () => {
    vi.mocked(toastZodErrorTree).mockReturnValueOnce(true);
    actions.sendEmailAction
      .mockResolvedValueOnce(failedWith("unipileProviderRejected"))
      .mockResolvedValueOnce({ ok: true, data: sentResult(null) });
    const { draft, store } = openSavedDraft();
    await store.sendDraft(draft);
    const notice = vi.mocked(toastZodErrorTree).mock.lastCall?.[1]?.id;

    await store.sendDraft(draft);

    expect(actions.sendEmailAction).toHaveBeenCalledTimes(2);
    expect(notice).toBeDefined();
    expect(toast.dismiss).toHaveBeenCalledWith(notice);
  });
});

describe("ThreadComposeStore email recipient validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function composeEmailReply(recipients: string[], cc: string[] = []) {
    const { store } = makeHarness();
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultSubject: "Subject",
      defaultRecipients: recipients,
      defaultCc: cc,
    });
    store.onChange("body", "Prepared reply");
    return store;
  }

  it.each([
    { label: "an invalid To address", recipients: ["not-an-email"], cc: [], field: "recipients" },
    { label: "an invalid Cc address", recipients: [RECIPIENT], cc: ["not-an-email"], field: "cc" },
  ])("reports $label in the viewer's language instead of zod's English text", async ({ recipients, cc, field }) => {
    const store = composeEmailReply(recipients, cc);

    await store.send();

    const tree = store.error as { properties?: Record<string, { errors: string[]; items?: { errors: string[] }[] }> };
    const node = tree.properties?.[field];
    const messages = [...(node?.errors ?? []), ...(node?.items ?? []).flatMap((item) => item?.errors ?? [])];
    expect(messages).toEqual(["Common.errors.invalidEmail"]);
    expect(actions.sendEmailAction).not.toHaveBeenCalled();
  });

  it("requires one recipient across all email fields and translates the empty-recipient error", async () => {
    const store = composeEmailReply([]);
    await store.send();
    expect(store.error?.properties?.recipients?.errors).toEqual(["Common.errors.emailRecipientsRequired"]);
    expect(actions.sendEmailAction).not.toHaveBeenCalled();
  });

  it.each(["cc", "bcc"] as const)("sends %s-only replies without adding the previous To recipients", async (field) => {
    const store = composeEmailReply([]);
    store.onChange(field, [RECIPIENT]);
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    await store.send();
    expect(actions.sendEmailAction).toHaveBeenCalledWith(expect.objectContaining({ to: [], [field]: [RECIPIENT] }));
  });

  it("restores Bcc-only draft fields, saves and sends them without promoting hidden recipients", async () => {
    const draft = message({
      provider: MessagingProvider.google,
      recipients: { to: [], cc: [], bcc: [attendee("hidden@example.com")] },
    });
    const { store } = makeHarness([draft]);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });
    store.loadDraft(draft);
    expect(store.form.recipients).toEqual([]);
    expect(store.form.bcc).toEqual(["hidden@example.com"]);
    expect(store.showCcBcc).toBe(true);
    actions.saveDraftAction.mockResolvedValue({ ok: true, data: draft });
    await store.saveDraft();
    expect(actions.saveDraftAction).toHaveBeenCalledWith(
      expect.objectContaining({
        recipients: [],
        cc: undefined,
        bcc: ["hidden@example.com"],
      }),
    );
    actions.sendEmailAction.mockResolvedValue(failure);
    await store.sendDraft(draft);
    store.initialize({
      provider: MessagingProvider.google,
      threadId: OTHER_THREAD_ID,
      defaultRecipients: ["unrelated@example.com"],
    });
    actions.sendEmailAction.mockResolvedValue({ ok: true, data: sentResult(null) });
    await store.retrySend(DRAFT_ID);
    expect(actions.sendEmailAction).toHaveBeenCalledTimes(2);
    for (const [input] of actions.sendEmailAction.mock.calls)
      expect(input).toEqual(expect.objectContaining({ threadId: THREAD_ID, to: [], bcc: ["hidden@example.com"] }));
  });

  it("rejects invalid Bcc addresses before delivery", async () => {
    const store = composeEmailReply([]);
    store.onChange("bcc", ["not-an-email"]);
    await store.send();
    expect(store.error?.properties?.bcc?.items?.[0]?.errors).toEqual(["Common.errors.invalidEmail"]);
    expect(actions.sendEmailAction).not.toHaveBeenCalled();
  });
});

describe("ThreadComposeStore draft refusals", () => {
  const NEWER_REVISION = "2026-09-04T10:05:00.000Z";
  const refusal = (code: string) => ({ ok: false as const, error: { errors: [`Common.errors.${code}`] }, code });

  beforeEach(() => vi.clearAllMocks());

  function editReply(code: string) {
    const draft = message({ provider: MessagingProvider.google });
    const harness = makeHarness([draft]);
    harness.store.initialize({
      provider: MessagingProvider.google,
      threadId: THREAD_ID,
      defaultRecipients: [RECIPIENT],
    });
    harness.store.loadDraft(draft);
    harness.store.onChange("body", "My edited reply");
    harness.store.onChange("cc", ["copy@example.com"]);
    actions.sendEmailAction.mockResolvedValueOnce(refusal(code));
    return harness;
  }

  it("puts the edited reply back and offers both versions when the draft changed meanwhile", async () => {
    const { detail, store } = editReply("draftChanged");

    await store.send();

    expect(store.form).toMatchObject({ body: "My edited reply", cc: ["copy@example.com"], recipients: [RECIPIENT] });
    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(store.editingDraftRevision).toBe(DRAFT_REVISION);
    expect(store.draftConflict).toBe(true);
    expect(store.hasUnsavedChanges).toBe(true);
    expect(store.getDeliveryStatus(DRAFT_ID)).toBeUndefined();
    expect(detail.messages.some((entry) => entry.id === DRAFT_ID)).toBe(false);
    expect(toastZodErrorTree).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("loads the latest saved version when the user chooses it", async () => {
    const { store } = editReply("draftChanged");
    await store.send();
    actions.getMessagingThreadAction.mockResolvedValue(
      threadDetail([
        message({ provider: MessagingProvider.google, bodyText: "Agent version", draftRevision: NEWER_REVISION }),
      ]),
    );

    await store.resolveDraftConflict("latest");

    expect(actions.getMessagingThreadAction).toHaveBeenCalledWith(THREAD_ID);
    expect(store.form.body).toBe("Agent version");
    expect(store.editingDraftRevision).toBe(NEWER_REVISION);
    expect(store.draftConflict).toBe(false);
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
  });

  it("leaves the draft conflict to the reload dialog when the workspace changed while reading the latest version", async () => {
    const { store } = editReply("draftChanged");
    await store.send();
    const workspaceChanged = {
      ok: false as const,
      failure: {
        kind: "conflict",
        issues: [{ code: "custom", path: [], message: "", customCode: "workspaceChanged" }],
      },
    };
    actions.getMessagingThreadAction.mockResolvedValue(workspaceChanged);
    workspaceNotice.notifyIfWorkspaceChanged.mockReturnValueOnce(true);

    await store.resolveDraftConflict("mine");

    expect(workspaceNotice.notifyIfWorkspaceChanged).toHaveBeenCalledWith(workspaceChanged);
    expect(store.draftConflict).toBe(true);
    expect(store.editingDraftId).toBe(DRAFT_ID);
    expect(store.form.body).toBe("My edited reply");
    expect(toast.error).not.toHaveBeenCalledWith("Common.errors.draftMessageNotFound", expect.anything());
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
  });

  it("sends the user's version against the latest revision when the user chooses it", async () => {
    const { store } = editReply("draftChanged");
    await store.send();
    actions.getMessagingThreadAction.mockResolvedValue(
      threadDetail([
        message({ provider: MessagingProvider.google, bodyText: "Agent version", draftRevision: NEWER_REVISION }),
      ]),
    );
    actions.sendEmailAction.mockResolvedValueOnce({
      ok: true,
      data: sentResult(message({ provider: MessagingProvider.google, isDraft: false, bodyText: "My edited reply" })),
    });

    await store.resolveDraftConflict("mine");

    expect(actions.sendEmailAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        threadId: THREAD_ID,
        body: "My edited reply",
        cc: ["copy@example.com"],
        draftMessageId: DRAFT_ID,
        draftRevision: NEWER_REVISION,
      }),
    );
    expect(store.draftConflict).toBe(false);
    expect(store.form.body).toBe("");
    expect(toast.success).toHaveBeenCalledWith("Inbox.compose.messageSent", expect.anything());
  });

  it("keeps the text but forgets the draft when it no longer exists", async () => {
    const { store } = editReply("draftMessageNotFound");

    await store.send();

    expect(store.form.body).toBe("My edited reply");
    expect(store.editingDraftId).toBeNull();
    expect(store.editingDraftRevision).toBeNull();
    expect(store.draftConflict).toBe(false);
  });

  it.each(["draftSendOutcomeUnknown", "draftSendInProgress"])(
    "keeps the text and the refused draft binding after %s so sending again stays refused",
    async (code) => {
      const { store } = editReply(code);

      await store.send();

      expect(store.form.body).toBe("My edited reply");
      expect(store.editingDraftId).toBe(DRAFT_ID);
      expect(store.editingDraftRevision).toBe(DRAFT_REVISION);
      expect(store.draftConflict).toBe(false);
    },
  );

  it("keeps the edited text but drops the binding when that draft was already sent, so the edits are not lost", async () => {
    const { store } = editReply("draftAlreadySent");

    await store.send();

    expect(store.form).toMatchObject({ body: "My edited reply", cc: ["copy@example.com"] });
    expect(store.editingDraftId).toBeNull();
    expect(store.editingDraftRevision).toBeNull();
    expect(store.draftConflict).toBe(false);
  });

  it("forgets the consumed draft conversation of a new email that was already sent", async () => {
    const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);
    store.onChange("body", "Edited new email");
    actions.sendEmailAction.mockResolvedValueOnce(refusal("draftAlreadySent"));

    await store.send();

    expect(store.form.body).toBe("Edited new email");
    expect(store.editingDraftId).toBeNull();
    expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: undefined });
  });

  it("restores a new-conversation draft and its conversation target after a refusal", async () => {
    const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);
    store.onChange("body", "Edited new email");
    actions.sendEmailAction.mockResolvedValueOnce(refusal("draftChanged"));

    await store.send();

    expect(store.newThreadTarget?.draftThreadId).toBe(DRAFT_THREAD_ID);
    expect(store.form.body).toBe("Edited new email");
    expect(store.draftConflict).toBe(true);
    actions.getMessagingThreadAction.mockResolvedValue(
      threadDetail([
        message({
          provider: MessagingProvider.google,
          messagingThreadId: DRAFT_THREAD_ID,
          draftRevision: NEWER_REVISION,
        }),
      ]),
    );
    actions.sendEmailAction.mockResolvedValueOnce({ ok: true, data: sentResult(null) });

    await store.resolveDraftConflict("mine");

    expect(actions.getMessagingThreadAction).toHaveBeenCalledWith(DRAFT_THREAD_ID);
    expect(actions.sendEmailAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        connectedAccountId: ACCOUNT_ID,
        body: "Edited new email",
        draftMessageId: DRAFT_ID,
        draftRevision: NEWER_REVISION,
      }),
    );
  });

  it("refreshes the conversation instead of failing when an unedited draft send is refused", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    actions.sendEmailAction.mockResolvedValueOnce(refusal("draftSendOutcomeUnknown"));

    await store.sendDraft(draft);

    expect(detail.refresh).toHaveBeenCalledOnce();
    expect(store.getDeliveryStatus(DRAFT_ID)).toBeUndefined();
    expect(store.form.body).toBe("");
  });

  it("keeps the refused text as a failed message when the composer already holds something else", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    store.onChange("body", "My edited reply");
    const pending = deferred<ReturnType<typeof refusal>>();
    actions.sendEmailAction.mockReturnValueOnce(pending.promise);

    const sending = store.send();
    store.onChange("body", "Something else");
    pending.resolve(refusal("draftChanged"));
    await sending;

    const kept = store.getPendingMessages(THREAD_ID);
    expect(store.form.body).toBe("Something else");
    expect(store.draftConflict).toBe(false);
    expect(kept).toEqual([expect.objectContaining({ bodyText: "My edited reply" })]);
    expect(kept[0].id).not.toBe(DRAFT_ID);
    expect(store.getDeliveryStatus(kept[0].id)).toBe("failed");
    expect(store.canRetry(kept[0].id)).toBe(false);
    expect(store.getDeliveryStatus(DRAFT_ID)).toBeUndefined();
    expect(detail.refresh).toHaveBeenCalledOnce();
  });

  it("tells the user nothing was sent again when a draft revision was already sent", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const { store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    actions.sendEmailAction.mockResolvedValueOnce({
      ok: true,
      data: { ...sentResult(message({ provider: MessagingProvider.google, isDraft: false })), repeated: true },
    });

    await store.sendDraft(draft);

    expect(toast.success).toHaveBeenCalledWith("Inbox.compose.draftSentEarlier", expect.anything());
  });

  it("keeps one lasting refusal toast when no conflict bar shows, and dismisses it once the user moves on", async () => {
    const { store } = editReply("draftSendOutcomeUnknown");

    await store.send();

    expect(toastZodErrorTree).toHaveBeenCalledOnce();
    const options = vi.mocked(toastZodErrorTree).mock.calls[0][1];
    expect(options).toMatchObject({ duration: Infinity, action: undefined });
    store.initialize({ provider: MessagingProvider.google, threadId: OTHER_THREAD_ID, defaultRecipients: [RECIPIENT] });
    expect(toast.dismiss).toHaveBeenCalledWith(options?.id);
  });

  it("replaces an earlier refusal toast instead of stacking another", async () => {
    const { store } = editReply("draftSendOutcomeUnknown");
    await store.send();
    const first = vi.mocked(toastZodErrorTree).mock.calls[0][1]?.id;
    actions.sendEmailAction.mockResolvedValueOnce(refusal("draftSendOutcomeUnknown"));

    await store.send();

    const second = vi.mocked(toastZodErrorTree).mock.calls[1][1]?.id;
    expect(toast.dismiss).toHaveBeenCalledWith(first);
    expect(second).toEqual(expect.any(String));
    expect(second).not.toBe(first);
  });

  it("dismisses the refusal toast when the user loads a draft", async () => {
    const { store } = editReply("draftSendOutcomeUnknown");
    await store.send();
    const options = vi.mocked(toastZodErrorTree).mock.calls[0][1];

    store.loadDraft(message({ provider: MessagingProvider.google, draftRevision: NEWER_REVISION }));

    expect(toast.dismiss).toHaveBeenCalledWith(options?.id);
  });

  it("ignores Send, Update draft and Send draft until the user resolves the conflict", async () => {
    const { store } = editReply("draftChanged");
    await store.send();

    await store.send();
    await store.saveDraft();
    await store.sendDraft(message({ provider: MessagingProvider.google, draftRevision: NEWER_REVISION }));

    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(store.form.body).toBe("My edited reply");
    expect(store.draftConflict).toBe(true);
  });

  it.each([
    ["unchanged", false],
    ["edited during the save", true],
  ])("clears a conflict once a draft save lands with the text %s", async (_label, editedDuringSave) => {
    const { store } = makeHarness();
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Saved reply");
    const pending = deferred<{ ok: true; data: MessagingMessageDto }>();
    actions.saveDraftAction.mockReturnValueOnce(pending.promise);

    const saving = store.saveDraft();
    runInAction(() => {
      store.draftConflict = true;
    });
    if (editedDuringSave) store.onChange("body", "Saved reply and more");
    pending.resolve({ ok: true, data: message({ provider: MessagingProvider.google, bodyText: "Saved reply" }) });
    await saving;

    expect(store.draftConflict).toBe(false);
  });

  it("shows a loading state while it reads the latest version and drops the answer for an older compose", async () => {
    const { store } = editReply("draftChanged");
    await store.send();
    const latest = deferred<ReturnType<typeof threadDetail>>();
    actions.getMessagingThreadAction.mockReturnValueOnce(latest.promise);

    const resolving = store.resolveDraftConflict("mine");
    expect(store.isLoading).toBe(true);
    await store.resolveDraftConflict("latest");
    store.initialize({ provider: MessagingProvider.google, threadId: OTHER_THREAD_ID, defaultRecipients: [RECIPIENT] });
    latest.resolve(threadDetail([message({ provider: MessagingProvider.google, draftRevision: NEWER_REVISION })]));
    await resolving;

    expect(actions.getMessagingThreadAction).toHaveBeenCalledOnce();
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
    expect(store.isLoading).toBe(false);
    expect(store.form).toMatchObject({ threadId: OTHER_THREAD_ID, body: "" });
  });

  it("forgets the vanished draft conversation of a new email so the next send starts a new one", async () => {
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
      attachmentsMeta: [DRAFT_FILE],
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);
    store.onChange("body", "Edited new email");
    actions.sendEmailAction.mockResolvedValueOnce(refusal("draftChanged"));
    await store.send();
    actions.getMessagingThreadAction.mockResolvedValue(threadDetail([]));

    await store.resolveDraftConflict("mine");

    expect(store.form.body).toBe("Edited new email");
    expect(store.editingDraftId).toBeNull();
    expect(store.draftFiles).toEqual([]);
    expect(store.draftConflict).toBe(false);
    expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: undefined });
    expect(toast.error).toHaveBeenCalledWith("Common.errors.draftMessageNotFound", expect.anything());
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();
  });

  it("forgets a new email's draft conversation that vanished before Update draft and keeps the text", async () => {
    const draft = message({
      provider: MessagingProvider.google,
      messagingThreadId: DRAFT_THREAD_ID,
      attachmentsMeta: [DRAFT_FILE],
    });
    const { store } = makeHarness([draft]);
    store.initializeNewThread({
      provider: MessagingProvider.google,
      connectedAccountId: ACCOUNT_ID,
      recipients: [{ identifier: RECIPIENT, displayName: null }],
      draftThreadId: DRAFT_THREAD_ID,
    });
    store.loadDraft(draft);
    store.onChange("body", "Edited new email");
    actions.saveDraftAction.mockResolvedValueOnce(refusal("threadNotFound"));

    await store.saveDraft();

    expect(actions.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({ threadId: DRAFT_THREAD_ID }));
    expect(store.form.body).toBe("Edited new email");
    expect(store.editingDraftId).toBeNull();
    expect(store.draftFiles).toEqual([]);
    expect(store.newThreadTarget).toMatchObject({ connectedAccountId: ACCOUNT_ID, draftThreadId: undefined });
    expect(toast.error).toHaveBeenCalledWith("Common.errors.draftMessageNotFound", expect.anything());
  });

  it.each([true, false])(
    "puts a refused new email back only when its composer can be shown again (%s)",
    async (reopened) => {
      const draft = message({ provider: MessagingProvider.google, messagingThreadId: DRAFT_THREAD_ID });
      const { store } = makeHarness([draft]);
      const onRestore = vi.fn(() => reopened);
      store.initializeNewThread({
        sourceContextKey: "record-channels",
        provider: MessagingProvider.google,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
        draftThreadId: DRAFT_THREAD_ID,
        onRestore,
      });
      store.loadDraft(draft);
      store.onChange("body", "Edited new email");
      actions.sendEmailAction.mockResolvedValueOnce(refusal("draftChanged"));

      await store.send();

      expect(onRestore).toHaveBeenCalledOnce();
      expect(store.form.body).toBe(reopened ? "Edited new email" : "");
      expect(store.draftConflict).toBe(reopened);
      expect(store.sourceContextKey).toBe(reopened ? "record-channels" : null);
      expect(store.getPendingMessages(DRAFT_THREAD_ID)).toEqual(
        reopened ? [] : [expect.objectContaining({ bodyText: "Edited new email" })],
      );
      expect(store.detachNewThread("record-channels")).toBe(reopened);
    },
  );

  it("lets the user edit refused text that was kept as a failed message", async () => {
    const draft = message({ provider: MessagingProvider.google });
    const { detail, store } = makeHarness([draft]);
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.loadDraft(draft);
    store.onChange("body", "My edited reply");
    const pending = deferred<ReturnType<typeof refusal>>();
    actions.sendEmailAction.mockReturnValueOnce(pending.promise);
    const sending = store.send();
    store.onChange("body", "Something else");
    pending.resolve(refusal("draftChanged"));
    await sending;
    const [kept] = store.getPendingMessages(THREAD_ID);
    store.loadDraft(message({ provider: MessagingProvider.google, attachmentsMeta: [DRAFT_FILE] }));

    expect(store.canEditRefused(kept.id)).toBe(true);
    store.editRefused(kept.id);

    expect(store.form.body).toBe("My edited reply");
    expect(store.editingDraftId).toBeNull();
    expect(store.draftFiles).toEqual([]);
    expect(store.getPendingMessages(THREAD_ID)).toEqual([]);
    expect(store.getDeliveryStatus(kept.id)).toBeUndefined();
    expect(detail.removeMessageById).toHaveBeenCalledWith(kept.id);
  });

  it("offers no edit for a failed send that can be retried", async () => {
    actions.sendEmailAction.mockResolvedValueOnce({ ...failure, retryable: true });
    const { store } = makeHarness();
    store.initialize({ provider: MessagingProvider.google, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
    store.onChange("body", "Reply");

    await store.send();

    const [failed] = store.getPendingMessages(THREAD_ID);
    expect(store.getDeliveryStatus(failed.id)).toBe("failed");
    expect(store.canEditRefused(failed.id)).toBe(false);
  });
});
