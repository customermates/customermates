import type { ComponentType, ReactElement, ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { AgentChatStore } from "../agent-chat.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: { children: ReactNode; href: string }) => createElement("a", props, children),
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({}) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatRelativeTime: () => "now", formatTime: () => "09:00" }),
}));
vi.mock("@/ee/agent-chat/agent-activity", () => ({
  agentActivityCopy: () => ({ approval: "Send the message" }),
  agentActivityGroupSummary: () => "",
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenuItem: ({ children, onSelect }: { children: ReactNode; onSelect: () => void }) =>
    createElement("button", { type: "button", onClick: onSelect }, children),
}));
vi.mock("@/components/ui/item-actions", () => ({
  ITEM_REVEAL_CLASS: "",
  ITEM_REVEAL_GROUP_CLASS: "",
  ItemActions: ({ children, menu }: { children: ReactNode; menu?: ReactNode }) =>
    createElement("div", null, children, menu),
  ItemActionsTrigger: ({ id }: { id?: string }) => createElement("button", { id, type: "button" }),
}));

import { AgentChatItemView } from "../agent-chat-items";
import { AgentChatStoreProvider } from "../agent-chat-store-context";
import { ConversationHistory } from "../conversation-history";

const StoreProvider = AgentChatStoreProvider as ComponentType<{ store: AgentChatStore; children?: ReactNode }>;

type Conversation = { id: string; title: string; updatedAt: Date };

const conversation = (id: string): Conversation => ({ id, title: id, updatedAt: new Date("2026-12-24T07:00:00Z") });

let host: HTMLDivElement;
let root: Root;
let answer: () => void;
let answered: Promise<void>;
let store: {
  archivedConversations: Conversation[];
  conversations: Conversation[];
} & Record<string, unknown>;

const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

function element(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found;
}

function press(label: string) {
  const button = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Missing button ${label}`);
  act(() => {
    button.focus();
    button.click();
  });
}

function render(content: ReactElement) {
  act(() =>
    root.render(
      createElement(
        "div",
        null,
        createElement(StoreProvider, { store: store as unknown as AgentChatStore }, content),
        createElement("textarea", { id: "agent-composer" }),
        createElement("input", { id: "elsewhere" }),
      ),
    ),
  );
}

function renderHistory() {
  render(
    createElement(
      "div",
      null,
      createElement("button", { id: "agent-history-back" }),
      createElement(ConversationHistory),
    ),
  );
}

const places = [
  {
    name: "a decision on an approval",
    start: () => {
      const item = observable({
        kind: "approval",
        id: "approval",
        activity: { kind: "messages.send", affectedResources: [], risk: "write" },
        submittedDecision: null as string | null,
      });
      store.respondToApproval = async () => {
        await answered;
        runInAction(() => {
          item.submittedDecision = "approve";
        });
      };
      render(createElement(AgentChatItemView, { item: item as never }));
      press("AgentChat.approval.approveOnceAction");
    },
    target: "agent-composer",
  },
  {
    name: "archiving a chat",
    start: () => {
      renderHistory();
      press("AgentChat.ui.archive");
    },
    target: "agent-history-second",
  },
  {
    name: "loading more chats",
    start: () => {
      renderHistory();
      act(() => element("agent-load-more-active").focus());
      act(() => element("agent-load-more-active").click());
    },
    target: "agent-history-older",
  },
  {
    name: "loading more archived chats",
    start: () => {
      renderHistory();
      act(() => element("agent-load-more-archived").focus());
      act(() => element("agent-load-more-archived").click());
    },
    target: "agent-archived-older-archived",
  },
];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  store = observable(
    {
      archivedConversations: [conversation("archived")],
      archivedConversationNextCursor: "more",
      conversations: [conversation("first"), conversation("second")],
      conversationNextCursor: "more",
      conversationId: null,
      conversationLoadPendingId: null,
      historyMutationPending: null,
      isHistoryOpen: true,
      isWorking: false,
      archiveConversation: async (id: string) => {
        await answered;
        runInAction(() => {
          store.conversations = store.conversations.filter((item) => item.id !== id);
        });
        return true;
      },
      loadMoreConversations: async (list: "active" | "archived") => {
        await answered;
        runInAction(() => {
          if (list === "active") store.conversations = [...store.conversations, conversation("older")];
          else store.archivedConversations = [...store.archivedConversations, conversation("older-archived")];
        });
      },
    },
    { archiveConversation: false, loadMoreConversations: false },
    { deep: false },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe.each(places)("the focus after $name", ({ start, target }) => {
  it("moves to the next useful place", async () => {
    start();
    await act(async () => {
      answer();
      await answered;
    });
    await nextFrame();
    await nextFrame();

    expect(document.activeElement).toBe(element(target));
  });

  it("stays in the field somebody has gone on to meanwhile", async () => {
    start();
    act(() => element("elsewhere").focus());
    await act(async () => {
      answer();
      await answered;
    });
    await nextFrame();
    await nextFrame();

    expect(document.activeElement).toBe(element("elsewhere"));
  });
});
