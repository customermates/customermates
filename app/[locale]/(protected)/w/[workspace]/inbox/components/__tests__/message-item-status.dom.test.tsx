import type { Root } from "react-dom/client";
import type { MessagingMessageDto } from "@/ee/messaging/inbox/inbox.schema";

import { observable, runInAction } from "mobx";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

const harness = vi.hoisted(() => ({ rootStore: {} as Record<string, unknown> }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatTime: () => "10:00",
    formatDescriptiveShortDateTime: () => "26/12/2026, 10:00",
  }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));

import { ConversationAnnouncer } from "../conversation-announcer";
import { MessageItem } from "../message-item";

const SENDING = "Inbox.compose.sendStarted";

let host: HTMLDivElement;
let root: Root;
let detail: { messageStatus: Record<string, "sending" | "failed">; announcement: string };

function outgoing(provider: MessagingProvider) {
  return {
    id: "message",
    messagingThreadId: "thread",
    connectedAccountId: "account",
    provider,
    direction: "outbound",
    sender: { identifier: "sender@example.com", displayName: "Sender" },
    recipients: { to: [], cc: [], bcc: [] },
    subject: "Subject",
    bodyText: "Words",
    bodyHtml: null,
    attachmentsMeta: [],
    reactions: [],
    isDraft: false,
    sentAt: new Date("2026-12-26T10:00:00.000Z"),
  } as unknown as MessagingMessageDto;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  detail = observable({ messageStatus: { message: "sending" }, announcement: "" });
  harness.rootStore = {
    messagingThreadDetailStore: detail,
    threadComposeStore: {
      getDeliveryStatus: () => undefined,
      canEditRefused: () => false,
      canRetry: () => false,
      pendingAttachments: {},
    },
    threadParticipantsStore: { setOpen: vi.fn() },
    connectedAccountsStore: { items: [] },
    userStore: { can: () => true },
    navigationGuard: {},
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a message on its way", () => {
  it.each([MessagingProvider.linkedin, MessagingProvider.google])(
    "says so in the conversation until it is out (%s)",
    (provider) => {
      act(() => root.render(<MessageItem isMine accountOwner={null} message={outgoing(provider)} />));
      expect(host.textContent).toContain(SENDING);

      act(() => {
        runInAction(() => (detail.messageStatus = {}));
      });

      expect(host.textContent).not.toContain(SENDING);
      expect(host.textContent).toContain("Words");
    },
  );

  it("shows the time of a chat message in place of the words once it is out", () => {
    act(() => root.render(<MessageItem isMine accountOwner={null} message={outgoing(MessagingProvider.linkedin)} />));
    expect(host.textContent).not.toContain("10:00");

    act(() => {
      runInAction(() => (detail.messageStatus = {}));
    });

    expect(host.textContent).toContain("10:00");
  });

  it("is announced to somebody who cannot see it", () => {
    const leaveScreen = vi.fn();
    const enterScreen = vi.fn(() => leaveScreen);
    harness.rootStore.messagingThreadDetailStore = Object.assign(detail, { enterScreen });
    act(() => root.render(<ConversationAnnouncer threadId="thread" />));
    expect(enterScreen).toHaveBeenCalledExactlyOnceWith("thread");
    const status = host.querySelector('[role="status"]');
    expect(status?.textContent).toBe("");

    act(() => {
      runInAction(() => (detail.announcement = SENDING));
    });

    expect(host.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe(SENDING);
    expect(leaveScreen).not.toHaveBeenCalled();
    act(() => root.render(null));
    expect(leaveScreen).toHaveBeenCalledOnce();
  });
});
