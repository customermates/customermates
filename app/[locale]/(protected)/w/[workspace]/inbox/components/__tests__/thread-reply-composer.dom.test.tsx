import type { Ref } from "react";
import type { Root } from "react-dom/client";
import type { EmailMarkdownEditorHandle } from "@/components/editor/email-markdown-editor";
import type { RootStore } from "@/core/stores/root.store";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

const actions = vi.hoisted(() => ({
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

function element<T extends HTMLElement>(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
}

const field = () => element<HTMLTextAreaElement>("inbox-reply-input");
const emailField = () => element<HTMLTextAreaElement>("email-text");
const replyButton = () => element<HTMLButtonElement>("inbox-reply-expand");
const sendButton = () => element<HTMLButtonElement>("inbox-reply-send");

function open(provider: MessagingProvider, draftConversation = false) {
  act(() =>
    root.render(
      <>
        <input id="elsewhere" />

        <ThreadReplyComposer
          defaultRecipients={[RECIPIENT]}
          defaultSubject="Subject"
          newThreadTarget={draftConversation ? DRAFT_TARGET : null}
          provider={provider}
          threadId={draftConversation ? DRAFT_THREAD_ID : THREAD_ID}
        />
      </>,
    ),
  );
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

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(SENT);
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
      refresh: vi.fn(() => Promise.resolve()),
    },
    messagingThreadsStore: { refreshInBackground: vi.fn() },
    navigationGuard: { register: vi.fn(), unregister: vi.fn(), isGuarding: false },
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
  ])("$label", async ({ typed, reconnects, left, notice }) => {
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
      fail(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    expect(field().value).toBe(left);
    if (notice) expect(toast.error).toHaveBeenCalledWith("Inbox.compose.sendOffline", expect.objectContaining(notice));
    else expect(toast.error).not.toHaveBeenCalled();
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

  it("is closed again when the conversation is left and opened anew", () => {
    open(MessagingProvider.linkedin);
    click(replyButton());

    leave();
    open(MessagingProvider.linkedin);

    expect(replyButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(document.body);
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
    open(MessagingProvider.linkedin);

    expect(field().value).toBe(text);
    expect(field().selectionStart).toBe(text.length);
    expect(document.activeElement).toBe(field());
    expect(store.form.threadId).toBe(THREAD_ID);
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
