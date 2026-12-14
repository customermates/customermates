import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  createMockDiModule,
  MOCK_ZOD_MODULE,
  MOCK_PRISMA_DB_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => ({ ...createMockDiModule(() => mockUser) }));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);

import { DomainEvent } from "@/features/event/domain-events";
import { ProcessMessageNewWebhookInteractor } from "../message/process-message-new-webhook.interactor";

const account = {
  id: "acc-1",
  companyId: "co-1",
  unipileAccountId: "acc_uni-1",
  provider: "whatsapp",
  status: "ok",
} as never;

const firstStored = new Date("2026-12-01T10:00:00.000Z");

function handler() {
  const ingest = {
    ingestMessageUnscoped: vi.fn().mockResolvedValue({
      isEcho: false,
      isDuplicate: false,
      message: { id: "message-1", unipileMessageId: "m-1", messagingThreadId: "thread-1", createdAt: firstStored },
    }),
  };
  const events = { publish: vi.fn().mockResolvedValue(undefined) };
  const interactor = new ProcessMessageNewWebhookInteractor(
    ingest as never,
    { findAccountByUnipileIdUnscoped: vi.fn().mockResolvedValue(account) } as never,
    events as never,
    () => ({ synchronize: () => Promise.resolve() }),
  );
  return { interactor, events };
}

function delivery(type: "message.new" | "message.update", receivedAt: Date) {
  return {
    type,
    account_id: "acc_uni-1",
    receivedAt,
    payload: {
      object: "Message",
      id: "m-1",
      chat_id: "c1@s.whatsapp.net",
      timestamp: "2026-12-01T09:59:59.000Z",
      text: "Lunch at noon?",
      is_sender: false,
      sender: { id: "u1", display_name: "Ana" },
    },
  } as never;
}

beforeEach(() => vi.clearAllMocks());

describe("a chat message delivered twice", () => {
  it("announces the message when its webhook stored it", async () => {
    const { interactor, events } = handler();
    await interactor.invoke(delivery("message.new", new Date(firstStored.getTime() - 1_000)));
    expect(events.publish).toHaveBeenCalledWith(
      DomainEvent.MESSAGING_MESSAGE_RECEIVED,
      expect.objectContaining({ entityId: "message-1" }),
      { systemCompanyId: "co-1" },
    );
  });

  it("does not announce it again when a later delivery finds it already stored", async () => {
    const { interactor, events } = handler();
    await interactor.invoke(delivery("message.new", new Date(firstStored.getTime() + 60_000)));
    expect(events.publish).not.toHaveBeenCalled();
  });

  it("still announces an edit of a stored message", async () => {
    const { interactor, events } = handler();
    await interactor.invoke(delivery("message.update", new Date(firstStored.getTime() + 60_000)));
    expect(events.publish).toHaveBeenCalledWith(
      DomainEvent.MESSAGING_MESSAGE_UPDATED,
      expect.objectContaining({ entityId: "message-1" }),
      { systemCompanyId: "co-1" },
    );
  });
});
