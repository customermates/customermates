import type { ReactNode } from "react";
import type { MessagingThread } from "@/ee/messaging/messaging.schema";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MessagingProvider, MessagingThreadState, MessagingThreadType } from "@/generated/prisma";

vi.mock("mobx-react-lite", () => ({ observer: <T>(component: T) => component }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatRelativeTime: () => "2 hours ago" }),
}));
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}));

import { ThreadRow } from "../thread-row";

const thread: MessagingThread = {
  id: "4aaaf6c2-6a8b-4d25-b551-acf34e399a46",
  connectedAccountId: "5ea98f35-59ce-4209-bba6-5c223c6c563f",
  unipileThreadId: "provider-thread",
  provider: MessagingProvider.google,
  type: MessagingThreadType.single,
  name: "Customer",
  subject: "Hello",
  preview: "Preview",
  previewKind: null,
  lastMessageAt: new Date("2026-01-02T00:00:00.000Z"),
  participants: [],
  state: MessagingThreadState.open,
  sharedToCrm: false,
  accountShared: false,
  isOwner: true,
  lastMessageFromSelf: false,
  lastSentMessageFromSelf: false,
  lastMessageSenderName: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
};

const row = (selected: boolean) =>
  renderToStaticMarkup(createElement(ThreadRow, { selected, thread, onClick: vi.fn() }));

describe("ThreadRow", () => {
  it("says which conversation is open", () => {
    expect(row(true)).toMatch(/^<button aria-current="true"/u);
    expect(row(false)).not.toContain("aria-current");
  });
});
