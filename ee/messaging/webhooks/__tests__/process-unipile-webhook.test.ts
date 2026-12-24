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
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

import { z } from "zod";
import * as ErrorReporter from "@/core/observability/server";

import { ProcessUnipileWebhookInteractor } from "../process-unipile-webhook.interactor";
import { UnipileRequestError } from "../../unipile-request-error";
import { DeferredWebhookError } from "@/core/errors/deferred-webhook-error";
import { UnmappableWebhookPayloadError } from "@/core/errors/unmappable-webhook-payload-error";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

function build(row: unknown, handlers: Record<string, { invoke: ReturnType<typeof vi.fn> }> = {}) {
  const events = {
    findWebhookEventByIdOrThrowUnscoped: vi.fn().mockResolvedValue(row),
    markWebhookEventProcessedUnscoped: vi.fn().mockResolvedValue(undefined),
    markWebhookEventFailedUnscoped: vi.fn().mockResolvedValue({ attemptCount: 1 }),
  };
  const accounts = { listAccountIdsByUnipileIdUnscoped: vi.fn().mockResolvedValue([]) };
  const interactor = new ProcessUnipileWebhookInteractor(events as any, accounts, handlers as any);

  return { interactor, events, accounts };
}

function row(payload: unknown, extra: Record<string, unknown> = {}) {
  return { id: EVENT_ID, processed: false, payload, ...extra };
}

const invoke = (interactor: ProcessUnipileWebhookInteractor) => interactor.invoke({ id: EVENT_ID });

beforeEach(() => vi.clearAllMocks());

describe("ProcessUnipileWebhookInteractor classification", () => {
  it("marks processed and clears nothing else when the handler succeeds", async () => {
    const receivedAt = new Date("2026-11-08T18:05:00.000Z");
    const handler = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor, events } = build(
      row({ type: "message.new", account_id: "acc_1", payload: {} }, { receivedAt }),
      {
        "message.new": handler,
      },
    );

    await invoke(interactor);

    expect(handler.invoke).toHaveBeenCalledWith(expect.objectContaining({ type: "message.new", receivedAt }));
    expect(events.markWebhookEventProcessedUnscoped).toHaveBeenCalledWith(EVENT_ID);
    expect(events.markWebhookEventFailedUnscoped).not.toHaveBeenCalled();
    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
  });

  it("hands an event of a provider account connected in two workspaces to the handler once per workspace", async () => {
    const handler = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor, events, accounts } = build(row({ type: "email.new", account_id: "acc_shared", payload: {} }), {
      "email.new": handler,
    });
    accounts.listAccountIdsByUnipileIdUnscoped.mockResolvedValue(["row-a", "row-b"]);

    await invoke(interactor);

    expect(accounts.listAccountIdsByUnipileIdUnscoped).toHaveBeenCalledWith("acc_shared");
    expect(handler.invoke.mock.calls.map(([envelope]) => envelope.connectedAccountId)).toEqual(["row-a", "row-b"]);
    expect(events.markWebhookEventProcessedUnscoped).toHaveBeenCalledTimes(1);
  });

  it("gives the connecting workspace its own connection when a hosted connect comes back as account.reconnect", async () => {
    const reconnect = { invoke: vi.fn().mockResolvedValue(undefined) };
    const add = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor, events, accounts } = build(
      row({ type: "account.reconnect", account_id: "acc_shared", state: "s" }),
      {
        "account.reconnect": reconnect,
        "account.add": add,
      },
    );
    accounts.listAccountIdsByUnipileIdUnscoped.mockResolvedValue(["row-other-workspace"]);

    await invoke(interactor);

    expect(reconnect.invoke.mock.calls.map(([envelope]) => envelope.connectedAccountId)).toEqual([
      "row-other-workspace",
    ]);
    expect(add.invoke).toHaveBeenCalledTimes(1);
    expect(add.invoke.mock.calls[0]?.[0]).toMatchObject({
      type: "account.add",
      account_id: "acc_shared",
      state: "s",
      onlyIfMissing: true,
    });
    expect(events.markWebhookEventProcessedUnscoped).toHaveBeenCalledWith(EVENT_ID);
  });

  it("does not hand a provider-side account.reconnect without hosted-auth state to account.add", async () => {
    const reconnect = { invoke: vi.fn().mockResolvedValue(undefined) };
    const add = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor, accounts } = build(row({ type: "account.reconnect", account_id: "acc_shared" }), {
      "account.reconnect": reconnect,
      "account.add": add,
    });
    accounts.listAccountIdsByUnipileIdUnscoped.mockResolvedValue(["row-a"]);

    await invoke(interactor);

    expect(reconnect.invoke).toHaveBeenCalledTimes(1);
    expect(add.invoke).not.toHaveBeenCalled();
  });

  it("reads the hosted-auth state from the payload of an account.reconnect when it is not at the top level", async () => {
    const reconnect = { invoke: vi.fn().mockResolvedValue(undefined) };
    const add = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor } = build(
      row({ type: "account.reconnect", account_id: "acc_shared", payload: { state: "s" } }),
      {
        "account.reconnect": reconnect,
        "account.add": add,
      },
    );

    await invoke(interactor);

    expect(add.invoke.mock.calls[0]?.[0]).toMatchObject({ type: "account.add", state: "s", onlyIfMissing: true });
  });

  it("hands account.add to its handler once, without a workspace target", async () => {
    const handler = { invoke: vi.fn().mockResolvedValue(undefined) };
    const { interactor, accounts } = build(row({ type: "account.add", account_id: "acc_shared", state: "s" }), {
      "account.add": handler,
    });
    accounts.listAccountIdsByUnipileIdUnscoped.mockResolvedValue(["row-a"]);

    await invoke(interactor);

    expect(accounts.listAccountIdsByUnipileIdUnscoped).not.toHaveBeenCalled();
    expect(handler.invoke).toHaveBeenCalledTimes(1);
    expect(handler.invoke.mock.calls[0]?.[0]).not.toHaveProperty("connectedAccountId");
  });

  it("retires a disconnected-account rejection without reporting it", async () => {
    const disconnected = new UnipileRequestError(
      401,
      "provider/invalid_authorization",
      '{"object":"Error","status":401,"type":"provider/invalid_authorization","title":"Invalid authorization","detail":"Account is disconnected.","req_id":"req-8gb"}',
    );
    const handler = { invoke: vi.fn().mockRejectedValue(disconnected) };
    const { interactor, events } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: true }),
    );
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
  });

  it("retries a transient provider rejection without reporting it", async () => {
    const unprocessable = new UnipileRequestError(
      422,
      "provider/unprocessable_entity",
      '{"object":"Error","status":422,"type":"provider/unprocessable_entity","title":"Unprocessable entity","detail":"LIST completed","req_id":"req-48tf"}',
    );
    const handler = { invoke: vi.fn().mockRejectedValue(unprocessable) };
    const { interactor, events } = build(row({ type: "email.delete", account_id: "acc_1", payload: {} }), {
      "email.delete": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: false }),
    );
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
  });

  it("retries a Unipile timeout without reporting it", async () => {
    const timeout = new UnipileRequestError(0, null, "{}");
    const handler = { invoke: vi.fn().mockRejectedValue(timeout) };
    const { interactor, events } = build(row({ type: "email.folder.create", account_id: "acc_1", payload: {} }), {
      "email.folder.create": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: false }),
    );
  });

  it("retries a deferred webhook without reporting it", async () => {
    const handler = { invoke: vi.fn().mockRejectedValue(new DeferredWebhookError("burst")) };
    const { interactor, events } = build(row({ type: "email.delete", account_id: "acc_1", payload: {} }), {
      "email.delete": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: false }),
    );
  });

  it.each([
    [429, "api/too_many_requests"],
    [429, "provider/rate_limited"],
    [500, "api/internal_error"],
    [502, null],
    [503, "provider/service_unavailable"],
  ])("retries a known webhook provider failure (%i %s) without reporting it", async (status, errorType) => {
    const providerError = new UnipileRequestError(status, errorType, '{"detail":"retry later"}');
    const handler = { invoke: vi.fn().mockRejectedValue(providerError) };
    const { interactor, events } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });

    const result = await invoke(interactor);

    expect(result).toEqual({ rateLimited: errorType === "api/too_many_requests" });
    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith({
      id: EVENT_ID,
      error: providerError.message,
      terminal: false,
    });
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
  });

  it.each([
    [429, "api/too_many_requests"],
    [500, "api/internal_error"],
    [502, null],
    [503, "provider/service_unavailable"],
  ])("reports an exhausted known provider failure once (%i %s)", async (status, errorType) => {
    const providerError = new UnipileRequestError(status, errorType, '{"detail":"retry later"}');
    const handler = { invoke: vi.fn().mockRejectedValue(providerError) };
    const { interactor, events } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });
    events.markWebhookEventFailedUnscoped.mockResolvedValue({ attemptCount: 10 });

    await invoke(interactor);

    expect(ErrorReporter.captureException).toHaveBeenCalledExactlyOnceWith(providerError, {
      tags: {
        eventType: "email.folder.update",
        webhookEventId: EVENT_ID,
        webhookRetryExhausted: "true",
      },
    });
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith({
      id: EVENT_ID,
      error: providerError.message,
      terminal: false,
    });
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
  });

  it("does not report an exhausted provider failure again after another concurrent increment", async () => {
    const providerError = new UnipileRequestError(429, "api/too_many_requests", '{"detail":"retry later"}');
    const handler = { invoke: vi.fn().mockRejectedValue(providerError) };
    const { interactor, events } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });
    events.markWebhookEventFailedUnscoped
      .mockResolvedValueOnce({ attemptCount: 10 })
      .mockResolvedValueOnce({ attemptCount: 11 });

    await Promise.all([invoke(interactor), invoke(interactor)]);

    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledTimes(2);
    expect(ErrorReporter.captureException).toHaveBeenCalledExactlyOnceWith(providerError, {
      tags: {
        eventType: "email.folder.update",
        webhookEventId: EVENT_ID,
        webhookRetryExhausted: "true",
      },
    });
  });

  it("reports an exhausted deferred webhook once", async () => {
    const deferred = new DeferredWebhookError("burst");
    const handler = { invoke: vi.fn().mockRejectedValue(deferred) };
    const { interactor, events } = build(row({ type: "email.delete", account_id: "acc_1", payload: {} }), {
      "email.delete": handler,
    });
    events.markWebhookEventFailedUnscoped.mockResolvedValue({ attemptCount: 10 });

    await invoke(interactor);

    expect(ErrorReporter.captureException).toHaveBeenCalledExactlyOnceWith(deferred, {
      tags: {
        eventType: "email.delete",
        webhookEventId: EVENT_ID,
        webhookRetryExhausted: "true",
      },
    });
  });

  it("still reports an unrelated Unipile rejection", async () => {
    const serverError = new UnipileRequestError(400, "api/unknown", '{"detail":"boom"}');
    const handler = { invoke: vi.fn().mockRejectedValue(serverError) };
    const { interactor } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).toHaveBeenCalledOnce();
  });

  it("still reports an unrelated error with a 429-shaped status", async () => {
    const unrelated = Object.assign(new Error("another dependency returned 429"), { status: 429 });
    const handler = { invoke: vi.fn().mockRejectedValue(unrelated) };
    const { interactor, events } = build(row({ type: "email.folder.update", account_id: "acc_1", payload: {} }), {
      "email.folder.update": handler,
    });

    await invoke(interactor);

    expect(ErrorReporter.captureException).toHaveBeenCalledExactlyOnceWith(unrelated, {
      tags: { webhookEventId: EVENT_ID, eventType: "email.folder.update" },
    });
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith({
      id: EVENT_ID,
      error: unrelated.message,
      terminal: false,
    });
  });

  it("marks a transient handler error non-terminal, captures it once, and does not rethrow", async () => {
    const handler = { invoke: vi.fn().mockRejectedValue(new Error("db down")) };
    const { interactor, events } = build(row({ type: "message.new", account_id: "acc_1", payload: {} }), {
      "message.new": handler,
    });

    await invoke(interactor);

    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, error: "db down", terminal: false }),
    );
    expect(ErrorReporter.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { webhookEventId: EVENT_ID, eventType: "message.new" },
    });
  });

  it("marks a handler ZodError terminal, captures it, and does not rethrow", async () => {
    const handler = { invoke: vi.fn().mockRejectedValue(new z.ZodError([])) };
    const { interactor, events } = build(row({ type: "message.new", account_id: "acc_1", payload: {} }), {
      "message.new": handler,
    });

    await invoke(interactor);

    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: true }),
    );
    expect(ErrorReporter.captureException).toHaveBeenCalledWith(expect.any(z.ZodError), {
      tags: { webhookEventId: EVENT_ID, eventType: "message.new" },
    });
  });

  it("marks an unmappable payload terminal with its id and no Sentry", async () => {
    const handler = { invoke: vi.fn().mockRejectedValue(new UnmappableWebhookPayloadError("m-1")) };
    const { interactor, events } = build(row({ type: "message.new", account_id: "acc_1", payload: {} }), {
      "message.new": handler,
    });

    await invoke(interactor);

    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: true, unipileMessageId: "m-1" }),
    );
    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
  });

  it("classifies a foreign-copy unmappable brand the same way", async () => {
    const brand = Symbol.for("customermates.unmappableWebhookPayload");
    const foreign = { [brand]: true, message: "unmappable", unipileMessageId: "m-2" };
    const handler = { invoke: vi.fn().mockRejectedValue(foreign) };
    const { interactor, events } = build(row({ type: "message.new", account_id: "acc_1", payload: {} }), {
      "message.new": handler,
    });

    await invoke(interactor);

    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: true, unipileMessageId: "m-2" }),
    );
    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
  });

  it("marks an ignored event type processed via its noop handler", async () => {
    const { interactor, events } = build(row({ type: "message.receipt.read", account_id: "acc_1", payload: {} }), {
      "message.receipt.read": { invoke: vi.fn().mockResolvedValue(undefined) },
    });

    await invoke(interactor);

    expect(events.markWebhookEventProcessedUnscoped).toHaveBeenCalledWith(EVENT_ID);
    expect(events.markWebhookEventFailedUnscoped).not.toHaveBeenCalled();
    expect(ErrorReporter.captureException).not.toHaveBeenCalled();
    expect(ErrorReporter.captureMessage).not.toHaveBeenCalled();
  });

  it("captures an unknown event type and marks it terminal", async () => {
    const { interactor, events } = build(row({ type: "something.else", account_id: "acc_1", payload: {} }));

    await invoke(interactor);

    expect(ErrorReporter.captureMessage).toHaveBeenCalledOnce();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, error: "Unhandled event type: something.else", terminal: true }),
    );
  });

  it("captures an envelope parse failure and marks it terminal", async () => {
    const { interactor, events } = build(row({ no: "type" }, { eventType: null }));

    await invoke(interactor);

    expect(ErrorReporter.captureException).toHaveBeenCalledOnce();
    expect(events.markWebhookEventFailedUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ id: EVENT_ID, terminal: true }),
    );
  });

  it("does nothing when the row is already processed", async () => {
    const handler = { invoke: vi.fn() };
    const { interactor, events } = build(
      row({ type: "message.new", account_id: "acc_1", payload: {} }, { processed: true }),
      {
        "message.new": handler,
      },
    );

    await invoke(interactor);

    expect(handler.invoke).not.toHaveBeenCalled();
    expect(events.markWebhookEventProcessedUnscoped).not.toHaveBeenCalled();
    expect(events.markWebhookEventFailedUnscoped).not.toHaveBeenCalled();
  });
});
