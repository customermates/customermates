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

import { ProcessEmailDeleteWebhookInteractor } from "../email/process-email-delete-webhook.interactor";
import { UnipileRequestError } from "../../unipile-request-error";
import { DeferredWebhookError } from "@/core/errors/deferred-webhook-error";

const account = {
  id: "acc-1",
  companyId: "co-1",
  unipileAccountId: "acc_uni-1",
  provider: "mail",
  status: "ok",
  folders: [
    { id: "F_INBOX", name: "INBOX", role: "INBOX", totalCount: null, unreadCount: null },
    { id: "F_ARCHIVE", name: "Archive", role: "ARCHIVE", totalCount: null, unreadCount: null },
    { id: "F_SENT", name: "Sent Mail", role: "SENT", totalCount: null, unreadCount: null },
    { id: "F_REFERENZ", name: "Referenz", role: null, totalCount: null, unreadCount: null },
    { id: "F_TRASH", name: "Trash", role: "TRASH", totalCount: null, unreadCount: null },
  ],
} as any;

const existingRow = {
  id: "msg-1",
  messagingThreadId: "thread-1",
  providerMessageId: "<rfc822@example.com>",
  sentAt: new Date("2026-07-01T10:00:00.000Z"),
} as any;

const envelope = {
  type: "email.delete",
  account_id: "acc_uni-1",
  payload: { email: { id: "OLD_ID_INBOX" }, folder_id: "F_INBOX" },
} as any;

function build(
  overrides: {
    existing?: unknown;
    recentDeletes?: number;
    listEmails?: () => Promise<unknown> | Promise<never>;
    listFolderEmails?: (input: { folderId: string }) => Promise<unknown>;
  } = {},
) {
  const ingest = {
    findMessageByUnipileIdUnscoped: vi
      .fn()
      .mockResolvedValue(overrides.existing === undefined ? existingRow : overrides.existing),
    moveEmailMessageUnscoped: vi.fn().mockResolvedValue({ id: "msg-1" }),
    hideGoneEmailUnscoped: vi.fn().mockResolvedValue({ id: "msg-1", messagingThreadId: "thread-1" }),
  };
  const accountRepo = {
    findAccountByUnipileIdOrThrowUnscoped: vi.fn().mockResolvedValue(account),
    findAccountByUnipileIdUnscoped: vi.fn().mockResolvedValue(account),
  };
  const eventService = { publish: vi.fn().mockResolvedValue(undefined) };
  const messagingService = {
    listEmails: vi.fn(overrides.listEmails ?? (() => Promise.resolve({ data: [] }))),
    listFolderEmails: vi.fn(overrides.listFolderEmails ?? (() => Promise.resolve({ data: [] }))),
  };
  const events = {
    countRecentEmailDeletesUnscoped: vi.fn().mockResolvedValue(overrides.recentDeletes ?? 1),
  };
  const interactor = new ProcessEmailDeleteWebhookInteractor(
    ingest as any,
    accountRepo as any,
    eventService as any,
    messagingService as any,
    events as any,
  );

  return { interactor, ingest, eventService, messagingService, events };
}

const relocatedEmail = {
  id: "NEW_ID_ARCHIVE",
  message_id: "<rfc822@example.com>",
  date: "2026-07-01T10:00:00.000Z",
  folders: ["F_ARCHIVE"],
};

beforeEach(() => vi.clearAllMocks());

describe("ProcessEmailDeleteWebhookInteractor", () => {
  it("ignores deletes for unknown messages without calling unipile", async () => {
    const { interactor, ingest, eventService, messagingService } = build({ existing: null });

    await interactor.invoke(envelope);

    expect(messagingService.listEmails).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("treats a relocated email as a move: updates the row, no delete, no event", async () => {
    const { interactor, ingest, eventService } = build({
      listEmails: () => Promise.resolve({ data: [relocatedEmail] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith({
      companyId: "co-1",
      connectedAccountId: "acc-1",
      unipileMessageId: "OLD_ID_INBOX",
      newUnipileMessageId: "NEW_ID_ARCHIVE",
      folderIds: ["F_ARCHIVE"],
    });
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("falls back to a per-folder sweep when the cross-folder list is unavailable", async () => {
    const { interactor, ingest, messagingService } = build({
      listEmails: () => Promise.reject(new UnipileRequestError(501, "api/not_implemented", "")),
      listFolderEmails: ({ folderId }) =>
        Promise.resolve({ data: folderId === "F_ARCHIVE" ? [{ ...relocatedEmail, folders: undefined }] : [] }),
    });

    await interactor.invoke(envelope);

    const sweptFolders = messagingService.listFolderEmails.mock.calls.map(([input]) => input.folderId);
    expect(sweptFolders).toEqual(["F_INBOX", "F_ARCHIVE", "F_SENT", "F_REFERENZ"]);
    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "NEW_ID_ARCHIVE", folderIds: ["F_ARCHIVE"] }),
    );
  });

  it("treats an email found only in a trash-class folder as deleted", async () => {
    const { interactor, ingest, eventService } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: "NEW_ID_TRASH", folders: ["F_TRASH"] }] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
    expect(eventService.publish).toHaveBeenCalledTimes(1);
  });

  it("hides the row and publishes when the email is found nowhere", async () => {
    const { interactor, ingest, eventService } = build();

    await interactor.invoke(envelope);

    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalledWith({
      companyId: "co-1",
      connectedAccountId: "acc-1",
      unipileMessageId: "OLD_ID_INBOX",
    });
    expect(eventService.publish).toHaveBeenCalledTimes(1);
  });

  it("defers an unchanged row during a burst, then reconciles it after the burst", async () => {
    vi.useFakeTimers();
    const { interactor, ingest, eventService, messagingService, events } = build({
      recentDeletes: 50,
      listEmails: () => Promise.resolve({ data: [relocatedEmail] }),
    });
    events.countRecentEmailDeletesUnscoped.mockResolvedValueOnce(50).mockResolvedValueOnce(1);

    const run = interactor.invoke({ ...envelope, receivedAt: new Date() }).catch((err: unknown) => err);
    await vi.runAllTimersAsync();
    await expect(run).resolves.toBeInstanceOf(DeferredWebhookError);

    expect(events.countRecentEmailDeletesUnscoped).toHaveBeenCalled();
    expect(messagingService.listEmails).not.toHaveBeenCalled();
    expect(messagingService.listFolderEmails).not.toHaveBeenCalled();
    expect(ingest.moveEmailMessageUnscoped).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();

    vi.useRealTimers();
    await interactor.invoke(envelope);

    expect(messagingService.listEmails).toHaveBeenCalledOnce();
    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledOnce();
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("does not destroy a row during a burst when the relocation adopted it under a new identifier", async () => {
    vi.useFakeTimers();
    const { interactor, ingest, messagingService } = build({ recentDeletes: 50 });
    ingest.findMessageByUnipileIdUnscoped.mockResolvedValueOnce(existingRow).mockResolvedValueOnce(null);

    const run = interactor.invoke(envelope);
    await vi.runAllTimersAsync();
    await run;
    vi.useRealTimers();

    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(messagingService.listEmails).not.toHaveBeenCalled();
    expect(messagingService.listFolderEmails).not.toHaveBeenCalled();
  });

  it("defers a burst row whose relocation cannot be correlated", async () => {
    vi.useFakeTimers();
    const { interactor, ingest, eventService, messagingService } = build({
      existing: { ...existingRow, providerMessageId: null },
      recentDeletes: 50,
    });

    const run = interactor.invoke(envelope).catch((err: unknown) => err);
    await vi.runAllTimersAsync();
    await expect(run).resolves.toBeInstanceOf(DeferredWebhookError);
    vi.useRealTimers();

    expect(messagingService.listEmails).not.toHaveBeenCalled();
    expect(messagingService.listFolderEmails).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("skips verification when the stored row has no rfc822 message id", async () => {
    const { interactor, ingest, messagingService } = build({
      existing: { ...existingRow, providerMessageId: null },
    });

    await interactor.invoke(envelope);

    expect(messagingService.listEmails).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
  });

  it("ignores candidates whose message id does not match", async () => {
    const { interactor, ingest } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, message_id: "<other@example.com>" }] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
  });

  it("treats a stable-id candidate in a new folder as a move (outlook)", async () => {
    const { interactor, ingest, eventService } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: "OLD_ID_INBOX", folders: ["F_ARCHIVE"] }] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "OLD_ID_INBOX", folderIds: ["F_ARCHIVE"] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("treats a candidate still listed only in the origin folder as gone", async () => {
    const { interactor, ingest, eventService } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: "OLD_ID_INBOX", folders: ["F_INBOX"] }] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).not.toHaveBeenCalled();
    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
    expect(eventService.publish).toHaveBeenCalledTimes(1);
  });

  it("keeps an email re-keyed under a new id in the origin folder (imap)", async () => {
    const { interactor, ingest, eventService } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: "NEW_ID_INBOX", folders: ["F_INBOX"] }] }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "NEW_ID_INBOX", folderIds: ["F_INBOX"] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
  });

  it("finds an email re-keyed in the origin folder in the per-folder sweep", async () => {
    const { interactor, ingest, messagingService } = build({
      listEmails: () => Promise.reject(new UnipileRequestError(501, "api/not_implemented", "")),
      listFolderEmails: ({ folderId }) =>
        Promise.resolve({
          data: folderId === "F_INBOX" ? [{ ...relocatedEmail, id: "NEW_ID_INBOX", folders: undefined }] : [],
        }),
    });

    await interactor.invoke(envelope);

    expect(messagingService.listFolderEmails.mock.calls.map(([input]) => input.folderId)).toEqual([
      "F_INBOX",
      "F_ARCHIVE",
      "F_SENT",
      "F_REFERENZ",
    ]);
    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "NEW_ID_INBOX", folderIds: ["F_INBOX"] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
  });

  it("keeps INBOX emails a re-ingest re-keyed in place, after the delete burst (forward email over imap)", async () => {
    vi.useFakeTimers();
    const inboxEmails = ["9f583266", "c87619bc", "040cddaa", "dc64489a"].map((key) => ({
      envelope: { ...envelope, payload: { email: { id: `OLD_${key}` }, folder_id: "F_INBOX" } },
      row: { ...existingRow, id: key, providerMessageId: `<${key}@example.com>` },
      email: { ...relocatedEmail, id: `NEW_${key}`, message_id: `<${key}@example.com>`, folders: ["F_INBOX"] },
    }));
    const { interactor, ingest, eventService, events } = build({
      listEmails: () => Promise.resolve({ data: inboxEmails.map(({ email }) => email) }),
    });
    events.countRecentEmailDeletesUnscoped.mockResolvedValue(50);
    for (const { row } of inboxEmails)
      ingest.findMessageByUnipileIdUnscoped.mockResolvedValueOnce(row).mockResolvedValueOnce(row);

    for (const item of inboxEmails) {
      const run = interactor.invoke(item.envelope).catch((err: unknown) => err);
      await vi.runAllTimersAsync();
      await expect(run).resolves.toBeInstanceOf(DeferredWebhookError);
    }
    vi.useRealTimers();

    events.countRecentEmailDeletesUnscoped.mockResolvedValue(1);
    for (const { row, envelope: retry } of inboxEmails) {
      ingest.findMessageByUnipileIdUnscoped.mockResolvedValueOnce(row);
      await interactor.invoke(retry);
    }

    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    expect(eventService.publish).not.toHaveBeenCalled();
    expect(
      ingest.moveEmailMessageUnscoped.mock.calls.map(([args]) => [args.newUnipileMessageId, args.folderIds]),
    ).toEqual(inboxEmails.map(({ email }) => [email.id, ["F_INBOX"]]));
  });

  it.each(["F_SENT", "F_REFERENZ", "F_ARCHIVE"])("keeps an email re-keyed in place in %s", async (folderId) => {
    const { interactor, ingest } = build({
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: `NEW_${folderId}`, folders: [folderId] }] }),
    });

    await interactor.invoke({ ...envelope, payload: { email: { id: `OLD_${folderId}` }, folder_id: folderId } });

    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: `NEW_${folderId}`, folderIds: [folderId] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
  });

  it("relocates past a stale origin entry of the old id to its new id", async () => {
    const { interactor, ingest } = build({
      listEmails: () =>
        Promise.resolve({
          data: [
            { ...relocatedEmail, id: "OLD_ID_INBOX", folders: ["F_INBOX"] },
            { ...relocatedEmail, id: "NEW_ID_INBOX", folders: ["F_INBOX"] },
          ],
        }),
    });

    await interactor.invoke(envelope);

    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "NEW_ID_INBOX", folderIds: ["F_INBOX"] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
  });

  it("searches instead of deferring again when a deferred delete is retried during a continuing burst", async () => {
    const { interactor, ingest, events } = build({
      recentDeletes: 50,
      listEmails: () => Promise.resolve({ data: [{ ...relocatedEmail, id: "NEW_ID_INBOX", folders: ["F_INBOX"] }] }),
    });

    await interactor.invoke({ ...envelope, receivedAt: new Date(Date.now() - 6 * 60_000) });

    expect(events.countRecentEmailDeletesUnscoped).not.toHaveBeenCalled();
    expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ newUnipileMessageId: "NEW_ID_INBOX", folderIds: ["F_INBOX"] }),
    );
    expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
  });

  it("hides a retried burst row without an rfc822 message id, like outside a burst", async () => {
    const { interactor, ingest, eventService } = build({
      existing: { ...existingRow, providerMessageId: null },
      recentDeletes: 50,
    });

    await interactor.invoke({ ...envelope, receivedAt: new Date(Date.now() - 6 * 60_000) });

    expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
    expect(eventService.publish).toHaveBeenCalledTimes(1);
  });

  describe("an email the workspace sent itself", () => {
    const sentRow = {
      ...existingRow,
      direction: "outbound",
      origin: "unipile",
      sentAt: new Date("2026-11-24T10:00:00.000Z"),
    };
    const sentEnvelope = { ...envelope, payload: { email: { id: "SENT_ID" }, folder_id: "F_SENT" } };

    it("keeps the row when the provider holds no copy of it", async () => {
      const { interactor, ingest, eventService } = build({ existing: sentRow });

      await interactor.invoke(sentEnvelope);

      expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
      expect(ingest.moveEmailMessageUnscoped).not.toHaveBeenCalled();
      expect(eventService.publish).not.toHaveBeenCalled();
    });

    it("keeps the row without a message id, also on a retried burst delete", async () => {
      const { interactor, ingest } = build({ existing: { ...sentRow, providerMessageId: null }, recentDeletes: 50 });

      await interactor.invoke({ ...sentEnvelope, receivedAt: new Date(Date.now() - 6 * 60_000) });

      expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    });

    it("keeps the row instead of deferring when a burst prevents the search", async () => {
      const { interactor, ingest } = build({ existing: sentRow, recentDeletes: 50 });
      vi.useFakeTimers();
      const done = interactor.invoke(sentEnvelope);
      await vi.runAllTimersAsync();
      await expect(done).resolves.toBeUndefined();
      vi.useRealTimers();

      expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    });

    it("searches a wider window around the local send time and re-keys the provider copy", async () => {
      const { interactor, ingest, messagingService } = build({
        existing: sentRow,
        listEmails: () =>
          Promise.resolve({
            data: [
              { ...relocatedEmail, id: "SENT_COPY_ID", date: "2026-11-24T10:00:07.000Z", folders: ["F_REFERENZ"] },
            ],
          }),
      });

      await interactor.invoke(sentEnvelope);

      expect(messagingService.listEmails).toHaveBeenCalledWith(
        expect.objectContaining({ after: "2026-11-24T09:58:00.000Z", before: "2026-11-24T10:02:00.000Z" }),
      );
      expect(ingest.moveEmailMessageUnscoped).toHaveBeenCalledWith(
        expect.objectContaining({ newUnipileMessageId: "SENT_COPY_ID", folderIds: ["F_REFERENZ"] }),
      );
      expect(ingest.hideGoneEmailUnscoped).not.toHaveBeenCalled();
    });

    it("still deletes an outbound email that was sent from another mail client", async () => {
      const { interactor, ingest } = build({ existing: { ...sentRow, origin: "external" } });

      await interactor.invoke(sentEnvelope);

      expect(ingest.hideGoneEmailUnscoped).toHaveBeenCalled();
    });
  });
});
