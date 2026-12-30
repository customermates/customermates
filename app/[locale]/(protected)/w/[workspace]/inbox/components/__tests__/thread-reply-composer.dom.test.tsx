import type { Ref } from "react";
import type { Root } from "react-dom/client";
import type { EmailMarkdownEditorHandle } from "@/components/editor/email-markdown-editor";
import type { RootStore } from "@/core/stores/root.store";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";

import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

const actions = vi.hoisted(() => ({
  discardDraftAction: vi.fn(),
  saveDraftAction: vi.fn(),
  sendChatMessageAction: vi.fn(),
  sendEmailAction: vi.fn(),
  startChatAction: vi.fn(),
}));
const harness = vi.hoisted(() => ({ replace: vi.fn(), rootStore: {} as Record<string, unknown> }));

vi.mock("../../actions", () => actions);
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace: harness.replace }), usePathname: () => "/inbox" }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/components/editor/email-markdown-editor", async () => {
  const { useImperativeHandle, useRef } = await import("react");
  type Props = {
    ref: Ref<EmailMarkdownEditorHandle>;
    value: string;
    onChange: (value: string) => void;
    onSubmitShortcut: () => void;
  };
  return {
    EmailMarkdownEditor: function EmailMarkdownEditor({ ref, value, onChange, onSubmitShortcut }: Props) {
      const field = useRef<HTMLTextAreaElement>(null);
      useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), insertText: () => undefined }));
      return (
        <textarea
          ref={field}
          id="email-text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.ctrlKey && event.key === "Enter") onSubmitShortcut();
          }}
        />
      );
    },
  };
});

import { DeleteConfirmationModal } from "@/components/modal/delete-confirmation-modal";
import { DeleteConfirmationModalStore } from "@/components/modal/delete-confirmation-modal.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";

import { MessageItem } from "../message-item";
import { MessagingThreadDetailStore } from "../messaging-thread-detail.store";
import { ThreadComposeStore } from "../thread-compose.store";
import { ThreadReplyComposer } from "../thread-reply-composer";

const ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";
const THREAD_ID = "00000000-0000-4000-8000-000000000002";
const DRAFT_THREAD_ID = "00000000-0000-4000-8000-000000000003";
const RECIPIENT = "recipient@example.com";
const SENT = {
  ok: true,
  data: { message: null, messageId: null, threadId: null, providerMessageId: null, repeated: false },
};
const REFUSED = { ok: false, error: { errors: ["Synthetic refusal"] } };
const BACK = "Inbox.compose.textRestored";
const DRAFT_TARGET = {
  connectedAccountId: ACCOUNT_ID,
  draftThreadId: DRAFT_THREAD_ID,
  recipients: [{ identifier: RECIPIENT, displayName: null }],
};

let host: HTMLDivElement;
let root: Root;
let store: ThreadComposeStore;
let record: { isOpen: boolean };

function element<T extends HTMLElement>(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
}

const field = () => element<HTMLTextAreaElement>("inbox-reply-input");
const emailField = () => element<HTMLTextAreaElement>("email-text");
const replyButton = () => element<HTMLButtonElement>("inbox-reply-expand");
const sendButton = () => element<HTMLButtonElement>("inbox-reply-send");

function conversation(provider: MessagingProvider, draftConversation = false) {
  return (
    <>
      <input id="elsewhere" />

      <ThreadReplyComposer
        defaultRecipients={[RECIPIENT]}
        defaultSubject="Subject"
        newThreadTarget={draftConversation ? DRAFT_TARGET : null}
        provider={provider}
        threadId={draftConversation ? DRAFT_THREAD_ID : THREAD_ID}
      />
    </>
  );
}

function open(provider: MessagingProvider, draftConversation = false) {
  act(() => root.render(conversation(provider, draftConversation)));
}

function leave() {
  act(() => root.render(null));
}

function type(into: HTMLTextAreaElement, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(into, text);
    into.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function pressSendShortcut(target: HTMLElement) {
  const event = new KeyboardEvent("keydown", {
    key: "Enter",
    code: "Enter",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function click(target: HTMLElement, detail = 1) {
  act(() => {
    const mouse = { bubbles: true, cancelable: true, detail };
    if (target.dispatchEvent(new MouseEvent("mousedown", mouse))) target.focus();
    target.dispatchEvent(new MouseEvent("click", mouse));
  });
}

function hold(action: { mockReturnValueOnce: (value: unknown) => unknown }) {
  let answer!: (value: unknown) => void;
  action.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  return (value: unknown) =>
    act(async () => {
      answer(value);
      await Promise.resolve();
    });
}

function onPhone() {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function savedDraft(provider: MessagingProvider) {
  return {
    id: "00000000-0000-4000-8000-000000000004",
    messagingThreadId: THREAD_ID,
    provider,
    subject: null,
    bodyText: "Prepared reply",
    recipients: { to: [], cc: [], bcc: [] },
    attachmentsMeta: [],
    isDraft: true,
    draftRevision: "2026-12-24T10:00:00.000Z",
  } as unknown as MessagingMessageDto;
}

function stubResizeObserver() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(SENT);
  record = observable({ isOpen: false });
  harness.rootStore = {
    userStore: { can: () => true, user: { id: "user", companyId: "company" } },
    connectedAccountsStore: { items: [], usableSendersFor: () => [{ id: ACCOUNT_ID }] },
    localeStore: { getTranslation: (key: string) => key },
    messagingThreadDetailStore: {
      thread: { id: THREAD_ID, connectedAccountId: ACCOUNT_ID },
      messages: [],
      appendMessage: vi.fn(),
      replaceMessageById: vi.fn(),
      removeMessageById: vi.fn(),
      setMessageStatus: vi.fn(),
      clearMessageStatus: vi.fn(),
      showsMessage: () => false,
      announce: vi.fn(),
      refresh: vi.fn(() => Promise.resolve()),
    },
    messagingThreadsStore: { refreshInBackground: vi.fn() },
    navigationGuard: { register: vi.fn(), unregister: vi.fn(), isGuarding: false },
    recordWorkspaceStore: { editor: record },
  };
  store = new ThreadComposeStore(harness.rootStore as unknown as RootStore);
  harness.rootStore.threadComposeStore = store;
  window.history.replaceState({}, "", `/en/inbox?threadId=${DRAFT_THREAD_ID}`);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the message field of a chat", () => {
  it("opens with the cursor in it and takes one message after the other", async () => {
    open(MessagingProvider.linkedin);
    click(replyButton());
    const opened = field();
    expect(document.activeElement).toBe(opened);
    const answerFirst = hold(actions.sendChatMessageAction);

    type(opened, "First message");
    pressSendShortcut(opened);

    expect(field()).toBe(opened);
    expect(opened.value).toBe("");
    expect(opened.disabled || opened.readOnly).toBe(false);
    expect(document.activeElement).toBe(opened);

    type(opened, "Second message");
    await answerFirst(SENT);

    expect(opened.value).toBe("Second message");
    expect(document.activeElement).toBe(opened);
    expect(actions.sendChatMessageAction).toHaveBeenCalledOnce();

    await act(async () => {
      pressSendShortcut(opened);
      await Promise.resolve();
    });

    expect(field()).toBe(opened);
    expect(opened.value).toBe("");
    expect(actions.sendChatMessageAction.mock.calls.map(([sent]) => (sent as { text: string }).text)).toEqual([
      "First message",
      "Second message",
    ]);
  });

  it.each([
    { label: "the shortcut", send: () => pressSendShortcut(field()) },
    { label: "the button", send: (detail: number) => click(sendButton(), detail) },
  ])("sends one message when $label is pressed twice", async ({ send }) => {
    open(MessagingProvider.linkedin);
    click(replyButton());
    const answer = hold(actions.sendChatMessageAction);
    type(field(), "One message");

    send(1);
    send(2);
    await answer(SENT);

    expect(actions.sendChatMessageAction).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(field());
  });

  it("gives the cursor back when the button was reached with the keyboard", async () => {
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "One message");
    act(() => sendButton().focus());

    await act(async () => {
      sendButton().click();
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(field());
  });

  it("takes the cursor back from the sheet it stands in", async () => {
    host.dataset.overlaySurface = "sheet";
    host.tabIndex = -1;
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "One message");
    act(() => host.focus());

    await act(() => store.send());

    expect(document.activeElement).toBe(field());
  });

  it("stays the same free field on a phone while it sends, and keeps the keyboard open", async () => {
    onPhone();
    open(MessagingProvider.linkedin);
    click(replyButton());
    const opened = field();
    expect(document.activeElement).toBe(opened);
    const answer = hold(actions.sendChatMessageAction);
    type(opened, "One message");

    click(sendButton());

    expect(field()).toBe(opened);
    expect(opened.disabled || opened.readOnly).toBe(false);
    expect(document.activeElement).toBe(opened);
    await answer(SENT);
    expect(field()).toBe(opened);
    expect(document.activeElement).toBe(opened);
  });

  it("does not open the keyboard of a phone again that somebody has closed", async () => {
    onPhone();
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "One message");
    act(() => field().blur());

    await act(async () => {
      sendButton().click();
      await Promise.resolve();
    });

    expect(actions.sendChatMessageAction).toHaveBeenCalledOnce();
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    { label: "with the cursor behind it", touch: false },
    { label: "on a phone, where the keyboard stays open", touch: true },
  ])("has its text back $label when sending fails", async ({ touch }) => {
    if (touch) onPhone();
    open(MessagingProvider.linkedin);
    click(replyButton());
    const opened = field();
    const answer = hold(actions.sendChatMessageAction);
    type(opened, "One message");
    click(sendButton());
    expect(opened.value).toBe("");

    await answer(REFUSED);

    expect(field()).toBe(opened);
    expect(opened.value).toBe("One message");
    expect(opened.disabled || opened.readOnly).toBe(false);
    expect(document.activeElement).toBe(opened);
    expect(opened.selectionStart).toBe("One message".length);
  });

  it("has its text back without taking the cursor from somebody who has gone on", async () => {
    open(MessagingProvider.linkedin);
    click(replyButton());
    const answer = hold(actions.sendChatMessageAction);
    type(field(), "One message");
    pressSendShortcut(field());
    act(() => element("elsewhere").focus());

    await answer(REFUSED);

    expect(field().value).toBe("One message");
    expect(document.activeElement).toBe(element("elsewhere"));
  });

  it.each([
    { label: "has its text back without a connection", left: "One message", notice: { description: BACK } },
    {
      label: "leaves the message to be tried again without a connection when somebody has written on",
      typed: "Next message",
      left: "Next message",
      notice: { action: expect.objectContaining({ label: "Inbox.compose.retry" }) },
    },
    { label: "stays empty when the connection came back before sending failed", reconnects: true, left: "" },
    { label: "stays empty when the failure is an answer of the server", answered: { digest: "synthetic" }, left: "" },
  ])("$label", async ({ typed, reconnects, answered, left, notice }) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    let fail!: (error: Error) => void;
    actions.sendChatMessageAction.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "One message");
    pressSendShortcut(field());
    if (typed) type(field(), typed);
    if (reconnects) window.dispatchEvent(new Event("online"));

    await act(async () => {
      fail(Object.assign(new TypeError("Failed to fetch"), answered));
      await Promise.resolve();
    });

    expect(field().value).toBe(left);
    if (notice) expect(toast.error).toHaveBeenCalledWith("Inbox.compose.sendOffline", expect.objectContaining(notice));
    else expect(toast.error).not.toHaveBeenCalled();
  });

  it("leaves a text that came back with its conversation when the page of another one opens", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    actions.sendChatMessageAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "One message");
    await act(async () => {
      pressSendShortcut(field());
      await Promise.resolve();
    });
    expect(field().value).toBe("One message");

    open(MessagingProvider.linkedin, true);

    expect(replyButton().getAttribute("aria-expanded")).toBe("false");
    expect(store.form.body).toBe("");
    expect(store.getPendingMessages(THREAD_ID)).toEqual([expect.objectContaining({ bodyText: "One message" })]);
    expect(toast.error).toHaveBeenLastCalledWith(
      "Inbox.compose.sendOffline",
      expect.objectContaining({ description: "Inbox.compose.textKept" }),
    );
  });

  it("opens a saved draft with the cursor behind its text", () => {
    open(MessagingProvider.linkedin);

    act(() => store.loadDraft(savedDraft(MessagingProvider.linkedin)));

    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe("Prepared reply".length);
  });

  it("gives the cursor back once a draft is saved, but not to somebody who has gone on", async () => {
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "Later");
    act(() => field().blur());
    actions.saveDraftAction.mockResolvedValue({ ok: false, error: { errors: ["Synthetic failure"] } });

    await act(() => store.saveDraft());
    expect(document.activeElement).toBe(field());

    act(() => element("elsewhere").focus());
    await act(() => store.saveDraft());
    expect(document.activeElement).toBe(element("elsewhere"));
  });

  it.each([
    { name: "goes on behind an emoji that was picked", goesOn: false },
    { name: "leaves somebody alone who has gone on after picking an emoji", goesOn: true },
  ])("$name", async ({ goesOn }) => {
    stubResizeObserver();
    open(MessagingProvider.linkedin);
    click(replyButton());
    type(field(), "Hi there");
    field().setSelectionRange(2, 2);
    const picker = host.querySelector<HTMLElement>('[aria-label="Inbox.compose.emojiPicker"]');
    await act(async () => {
      picker?.focus();
      picker?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const emoji = document.querySelector<HTMLElement>('[role="dialog"] button');
    const picked = emoji?.textContent ?? "";
    await act(async () => {
      emoji?.focus();
      emoji?.click();
      if (goesOn) element("elsewhere").focus();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(picked).not.toBe("");
    expect(field().value).toBe(`Hi${picked} there`);
    expect(document.activeElement).toBe(goesOn ? element("elsewhere") : field());
    if (!goesOn) expect(field().selectionStart).toBe(2 + picked.length);
  });

  it("is closed again when the conversation is left and opened anew", () => {
    open(MessagingProvider.linkedin);
    click(replyButton());

    leave();
    open(MessagingProvider.linkedin);

    expect(replyButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(document.body);
  });

  it("has the notices above it for as long as it is open", () => {
    const clearance = () => document.documentElement.style.getPropertyValue("--unsaved-changes-bar-clearance");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: window.innerHeight - 120,
      bottom: window.innerHeight,
    } as DOMRect);
    open(MessagingProvider.linkedin);
    expect(clearance()).toBe("");

    click(replyButton());
    expect(clearance()).toBe("120px");

    leave();
    expect(clearance()).toBe("");
  });

  it.each([
    { label: "nothing", text: "", touch: false },
    { label: "a second message", text: "Second message", touch: false },
    { label: "a second message on a phone", text: "Second message", touch: true },
  ])("moves on to the conversation the first message started with $label in it", async ({ text, touch }) => {
    if (touch) onPhone();
    actions.startChatAction.mockResolvedValue({ ok: true, data: { ...SENT.data, threadId: THREAD_ID } });
    open(MessagingProvider.linkedin, true);
    click(replyButton());
    type(field(), "First message");
    await act(async () => {
      pressSendShortcut(field());
      await Promise.resolve();
    });
    expect(harness.replace).toHaveBeenCalledExactlyOnceWith(`/inbox?threadId=${THREAD_ID}`, { scroll: false });

    type(field(), text);
    leave();
    expect(renderToStaticMarkup(conversation(MessagingProvider.linkedin))).toContain('id="inbox-reply-input"');
    open(MessagingProvider.linkedin);

    expect(field().value).toBe(text);
    expect(field().selectionStart).toBe(text.length);
    expect(document.activeElement).toBe(field());
    expect(store.form.threadId).toBe(THREAD_ID);
  });
});

describe("the button that edits a saved draft", () => {
  let guard: NavigationGuardController;

  function edit() {
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-message-actions] [aria-label="Inbox.compose.draftEdit"]')?.click(),
    );
  }

  beforeEach(() => {
    guard = new NavigationGuardController();
    Object.assign(harness.rootStore, { navigationGuard: guard, threadParticipantsStore: { setOpen: vi.fn() } });
    const message = {
      ...savedDraft(MessagingProvider.linkedin),
      direction: "outbound",
      sender: { identifier: RECIPIENT, displayName: "Sender" },
      reactions: [],
    } as unknown as MessagingMessageDto;
    Object.assign(harness.rootStore.messagingThreadDetailStore as object, {
      thread: { id: THREAD_ID, connectedAccountId: ACCOUNT_ID, isOwner: true, accountShared: false },
      messages: [message],
      messageStatus: {},
    });
    act(() =>
      root.render(
        <>
          <MessageItem isMine accountOwner={null} message={message} />

          {conversation(MessagingProvider.linkedin)}
        </>,
      ),
    );
  });

  it("asks before the draft takes the place of what is being typed", () => {
    click(replyButton());
    type(field(), "Half a sentence");

    edit();
    expect(guard.isPending).toBe(true);
    act(() => guard.cancel());
    expect(field().value).toBe("Half a sentence");

    edit();
    act(() => guard.confirm());
    expect(field().value).toBe("Prepared reply");
  });

  it("opens the draft at once when nothing is typed", () => {
    edit();

    expect(guard.isPending).toBe(false);
    expect(field().value).toBe("Prepared reply");
  });
});

describe("the bin beside a saved draft", () => {
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));
  const bin = () => host.querySelector<HTMLElement>('[data-message-actions] [aria-label="Common.actions.discard"]');
  const question = () => document.querySelector('[data-slot="confirm-dialog"]');
  const conversationRegion = () => host.querySelector<HTMLElement>('[role="region"]');
  const press = async (target: HTMLElement | null) => {
    if (target) click(target);
    await settle();
  };
  let detail: MessagingThreadDetailStore;

  const Conversation = observer(() => (
    <div aria-label="Conversation" role="region" tabIndex={-1}>
      {detail.messages.map((message) => (
        <MessageItem key={message.id} isMine accountOwner={null} message={message} />
      ))}
    </div>
  ));

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    stubResizeObserver();
    Object.assign(harness.rootStore, { registerModalStore: vi.fn(), threadParticipantsStore: { setOpen: vi.fn() } });
    const participant = { identifier: RECIPIENT, displayName: "Ada Example", isSelf: false };
    detail = new MessagingThreadDetailStore(harness.rootStore as unknown as RootStore);
    runInAction(() => {
      detail.thread = {
        id: THREAD_ID,
        type: "single",
        provider: MessagingProvider.linkedin,
        participants: [participant],
        isOwner: true,
        accountShared: false,
      } as never;
      detail.messages = [
        {
          ...savedDraft(MessagingProvider.linkedin),
          direction: "outbound",
          sender: participant,
          reactions: [],
        } as unknown as MessagingMessageDto,
      ];
    });
    harness.rootStore.messagingThreadDetailStore = detail;
    harness.rootStore.deleteConfirmationModalStore = new DeleteConfirmationModalStore(
      harness.rootStore as unknown as RootStore,
    );
    act(() =>
      root.render(
        <>
          <Conversation />

          <DeleteConfirmationModal />
        </>,
      ),
    );
  });

  it("asks first and gives the keyboard back when the draft stays", async () => {
    await press(bin());

    expect(actions.discardDraftAction).not.toHaveBeenCalled();
    expect(question()?.textContent).toContain("Inbox.draftReview.discardConfirmDescription");
    await press(document.getElementById("confirm-delete-cancel"));

    expect(question()).toBeNull();
    expect(detail.messages).toHaveLength(1);
    expect(document.activeElement).toBe(bin());
  });

  it("deletes the draft once it is confirmed and leaves the keyboard in the conversation", async () => {
    await press(bin());
    await press(document.getElementById("confirm-delete"));

    expect(actions.discardDraftAction).toHaveBeenCalledOnce();
    expect(question()).toBeNull();
    expect(detail.messages).toHaveLength(0);
    expect(document.activeElement).toBe(conversationRegion());
  });

  it("keeps the question open when the draft could not be discarded", async () => {
    actions.discardDraftAction.mockResolvedValue(REFUSED);
    await press(bin());
    await press(document.getElementById("confirm-delete"));

    expect(question()).not.toBeNull();
    expect(detail.messages).toHaveLength(1);
  });
});

describe("the reply to an email", () => {
  function sendEmail() {
    open(MessagingProvider.google);
    click(replyButton());
    type(emailField(), "Reply");
    const answer = hold(actions.sendEmailAction);
    return answer;
  }

  it("opens with the cursor in it, closes after sending and leaves the focus on its button", async () => {
    const answer = sendEmail();
    expect(document.activeElement).toBe(emailField());

    pressSendShortcut(emailField());

    expect(document.getElementById("email-text")).toBeNull();
    expect(document.activeElement).toBe(replyButton());
    await answer(SENT);
    expect(document.activeElement).toBe(replyButton());
  });

  it("stays closed when the shortcut or the button is pressed twice", async () => {
    const answer = sendEmail();

    pressSendShortcut(emailField());
    expect(pressSendShortcut(replyButton()).defaultPrevented).toBe(true);
    click(replyButton(), 2);

    expect(document.getElementById("email-text")).toBeNull();
    await answer(SENT);
    expect(actions.sendEmailAction).toHaveBeenCalledOnce();

    click(replyButton());
    expect(document.activeElement).toBe(emailField());
  });

  it("opens without the keyboard of a phone", () => {
    onPhone();
    open(MessagingProvider.google);

    click(replyButton());

    expect(emailField().value).toBe("");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("the message field of a record", () => {
  const TEXT = "Not sent yet";

  function write(provider: MessagingProvider, body: string) {
    act(() => {
      store.initializeNewThread({
        sourceContextKey: "record:1",
        provider,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: RECIPIENT, displayName: null }],
      });
      store.onChange("body", body);
    });
  }

  function openWindow(provider: MessagingProvider, state = "open") {
    act(() =>
      root.render(
        <>
          <input id="elsewhere" />

          <button id="opener" type="button" />

          <div data-state={state}>
            <ThreadReplyComposer bare provider={provider} />
          </div>
        </>,
      ),
    );
  }

  it.each([
    { provider: MessagingProvider.linkedin, shown: field },
    { provider: MessagingProvider.google, shown: emailField },
  ])("opens with the cursor behind a $provider text that came back", ({ provider, shown }) => {
    write(provider, TEXT);

    openWindow(provider);

    expect(shown().value).toBe(TEXT);
    expect(document.activeElement).toBe(shown());
    if (provider === MessagingProvider.linkedin) expect(field().selectionStart).toBe(TEXT.length);
  });

  it("leaves the focus where it is when it opens empty", () => {
    write(MessagingProvider.linkedin, "");

    openWindow(MessagingProvider.linkedin);

    expect(document.activeElement).toBe(document.body);
  });

  it("does not open the keyboard of a phone for a text that came back", () => {
    onPhone();
    write(MessagingProvider.linkedin, TEXT);

    openWindow(MessagingProvider.linkedin);

    expect(document.activeElement).toBe(document.body);
  });

  it("gives the cursor back once a draft could not be saved", async () => {
    write(MessagingProvider.linkedin, TEXT);
    openWindow(MessagingProvider.linkedin);
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, error: { errors: ["Synthetic refusal"] } });
    act(() => field().blur());

    await act(() => store.saveDraft());

    expect(document.activeElement).toBe(field());
  });

  it("does not pull the cursor into a window that is closing", () => {
    write(MessagingProvider.linkedin, TEXT);
    openWindow(MessagingProvider.linkedin);
    act(() => field().blur());
    openWindow(MessagingProvider.linkedin, "closed");

    act(() => void store.send());

    expect(document.activeElement).toBe(document.body);
  });

  it("does not take the cursor from somebody who writes elsewhere", () => {
    openWindow(MessagingProvider.linkedin);
    write(MessagingProvider.linkedin, "");
    element("elsewhere").focus();

    write(MessagingProvider.linkedin, TEXT);
    act(() => {
      store.cursorVersion++;
    });

    expect(document.activeElement).toBe(element("elsewhere"));
  });
});

describe("the reply while a record is open over its conversation", () => {
  const OTHER = "To another person";

  function writeFromRecord() {
    act(() => {
      record.isOpen = true;
      store.initializeNewThread({
        sourceContextKey: "record:1",
        provider: MessagingProvider.whatsapp,
        connectedAccountId: ACCOUNT_ID,
        recipients: [{ identifier: "another@example.com", displayName: null }],
        onRestore: () => true,
      });
      store.onChange("body", OTHER);
    });
  }

  function closeRecord() {
    act(() => {
      record.isOpen = false;
    });
  }

  it("does not open for the person of the record", async () => {
    open(MessagingProvider.google);
    writeFromRecord();
    expect(replyButton().textContent).toBe("Inbox.compose.writeReply");

    await act(() => store.send());
    expect(document.activeElement).toBe(document.body);
    click(replyButton());

    expect(document.getElementById("inbox-reply-input")).toBeNull();
    expect(replyButton().textContent).toBe("Inbox.compose.writeReply");
  });

  it.each([
    { label: "sent", finish: () => store.send() },
    {
      label: "discarded",
      finish: () => {
        store.discardNewThread();
        return Promise.resolve();
      },
    },
  ])("goes to its own conversation after a message from the record was $label", async ({ finish }) => {
    open(MessagingProvider.linkedin);
    writeFromRecord();
    await act(finish);
    closeRecord();
    actions.startChatAction.mockClear();

    click(replyButton());
    type(field(), "Reply");
    await act(async () => {
      pressSendShortcut(field());
      await Promise.resolve();
    });

    expect(actions.startChatAction).not.toHaveBeenCalled();
    expect(actions.sendChatMessageAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threadId: THREAD_ID, text: "Reply" }),
    );
  });

  it("leaves the message from the record where it is being written when the conversation has news", () => {
    open(MessagingProvider.linkedin);
    writeFromRecord();

    open(MessagingProvider.linkedin);

    expect(store.isDetachedNewThread).toBe(false);
    expect(store.form.body).toBe(OTHER);
  });

  it.each([
    { label: "is back in the record that is still open", open: true },
    { label: "does not get in the way of the reply once the record is closed", open: false },
  ])("a message from the record that was not sent $label", async ({ open: stillOpen }) => {
    open(MessagingProvider.linkedin);
    writeFromRecord();
    const answer = hold(actions.startChatAction);
    act(() => void store.send());
    if (!stillOpen) closeRecord();

    await answer(REFUSED);

    expect(store.form.body).toBe(stillOpen ? OTHER : "");
    expect(store.form.threadId).toBe(stillOpen ? "" : THREAD_ID);
  });

  it.each([
    { label: "its record closes", arrives: false },
    { label: "somebody has brought it along", arrives: true },
  ])("waits for an unfinished message when $label", ({ arrives }) => {
    if (!arrives) open(MessagingProvider.linkedin);
    writeFromRecord();
    closeRecord();
    if (arrives) open(MessagingProvider.linkedin);

    expect(store.isDetachedNewThread).toBe(true);
    expect(store.form.body).toBe(OTHER);

    act(() => store.discardNewThread());
    expect(store.form.threadId).toBe(THREAD_ID);
  });
});

describe("the icons of the reply", () => {
  it.each(["attachFiles", "emojiPicker", "moreSendOptions"])("names %s when the pointer rests on it", async (name) => {
    stubResizeObserver();
    open(MessagingProvider.linkedin);
    click(replyButton());
    const icon = document.querySelector(`[aria-label="Inbox.compose.${name}"]`);
    if (!icon) throw new Error(`Missing ${name}`);

    await act(async () => {
      icon.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve));
    });

    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(`Inbox.compose.${name}`);
  });
});
