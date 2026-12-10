import { describe, it, expect, vi, beforeEach } from "vitest";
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
import { UnipileRequestError } from "../../unipile-request-error";
import {
  EMAIL_BODY_FETCH_TIMEOUT_MS,
  ProcessEmailNewWebhookInteractor,
} from "../email/process-email-new-webhook.interactor";

const account = {
  id: "acc-1",
  companyId: "co-1",
  unipileAccountId: "acc_uni-1",
  provider: "mail",
  status: "ok",
  emailAddress: "me@example.test",
  sentFolderIds: [],
};

const headersOnly = {
  id: "mail-1",
  message_id: "<mail-1@example.test>",
  thread_id: "thread-1",
  subject: "Re: Intro call",
  body: "",
  snippet: "Hello, thank you for your reply. At the moment we…",
  date: "2026-12-10T09:39:40.000Z",
  folders: ["INBOX"],
  from: [{ email: "sender@example.test", display_name: "Sender" }],
  to: [{ email: "me@example.test", display_name: "Me" }],
};

const fullEmail = {
  ...headersOnly,
  body: "<p>Hello, thank you for your reply. At the moment we plan this internally.</p>",
  folders: [],
};

function setup(getEmail: ReturnType<typeof vi.fn>) {
  const ingest = {
    ingestMessageUnscoped: vi.fn().mockResolvedValue({
      isEcho: false,
      message: { id: "row-1", messagingThreadId: "t-1", createdAt: new Date() },
    }),
  };
  const publish = vi.fn().mockResolvedValue(undefined);
  const interactor = new ProcessEmailNewWebhookInteractor(
    ingest as never,
    { findAccountByUnipileIdUnscoped: vi.fn().mockResolvedValue(account) } as never,
    { publish } as never,
    () => ({ synchronize: () => Promise.resolve() }) as never,
    { getEmail } as never,
  );
  return { ingest, publish, interactor };
}

function webhook(email: Record<string, unknown>) {
  return { type: "email.new" as const, account_id: "acc_uni-1", payload: { email } };
}

beforeEach(() => vi.clearAllMocks());

describe("a new email is announced only with its body", () => {
  it("reads the full email when the webhook carries only headers and the snippet", async () => {
    const getEmail = vi.fn().mockResolvedValue(fullEmail);
    const { ingest, publish, interactor } = setup(getEmail);

    await interactor.invoke(webhook(headersOnly) as never);

    expect(getEmail).toHaveBeenCalledWith({
      accountId: "acc_uni-1",
      emailId: "mail-1",
      timeoutMs: EMAIL_BODY_FETCH_TIMEOUT_MS,
    });
    const stored = ingest.ingestMessageUnscoped.mock.calls[0]?.[0].message;
    expect(stored.bodyHtml).toBe(fullEmail.body);
    expect(stored.bodyText).toContain("we plan this internally");
    expect(stored.folderIds).toEqual(["INBOX"]);
    expect(ingest.ingestMessageUnscoped.mock.invocationCallOrder[0]).toBeGreaterThan(
      getEmail.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(publish).toHaveBeenCalledWith(DomainEvent.MESSAGING_EMAIL_RECEIVED, expect.anything(), expect.anything());
  });

  it("stores and announces nothing while the provider is briefly unavailable, so the webhook is retried", async () => {
    const getEmail = vi.fn().mockRejectedValue(new UnipileRequestError(503, null, "unavailable"));
    const { ingest, publish, interactor } = setup(getEmail);

    await expect(interactor.invoke(webhook(headersOnly) as never)).rejects.toBeInstanceOf(UnipileRequestError);

    expect(ingest.ingestMessageUnscoped).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("keeps the webhook copy when the provider no longer has the email", async () => {
    const getEmail = vi.fn().mockRejectedValue(new UnipileRequestError(404, "resource/not_found", "gone"));
    const { ingest, publish, interactor } = setup(getEmail);

    await interactor.invoke(webhook(headersOnly) as never);

    expect(ingest.ingestMessageUnscoped).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("does not read the email again when the webhook already carries the body", async () => {
    const getEmail = vi.fn();
    const { ingest, interactor } = setup(getEmail);

    await interactor.invoke(webhook(fullEmail) as never);

    expect(getEmail).not.toHaveBeenCalled();
    expect(ingest.ingestMessageUnscoped.mock.calls[0]?.[0].message.bodyHtml).toBe(fullEmail.body);
  });
});
