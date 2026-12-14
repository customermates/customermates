import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, MOCK_PRISMA_DB_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);

import { runWithTenant } from "@/core/decorators/tenant-context";
import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DomainEvent } from "@/features/event/domain-events";
import { IncomingWebhookEngine } from "../incoming-webhook-engine";
import { incomingWebhookBodyOnlySignature, incomingWebhookSignatureHeader } from "../incoming-webhook-signature";
import { incomingWebhookToken } from "../incoming-webhook-token";
import { INCOMING_WEBHOOK_LIMITS } from "../incoming-webhook.schema";
import { ReceiveIncomingWebhookInteractor } from "../receive-incoming-webhook.interactor";
import {
  COMPANY_ID,
  CONTACT_FIELD,
  HOOK_ID,
  NAME_FIELD,
  PAYLOAD,
  SECRET,
  TYPE_ID,
  USER_ID,
  createMapping,
  createModel,
} from "./incoming-webhook-fixtures";

const RECORD_ID = "00000000-0000-4000-8000-0000000000aa";
const EXISTING_ID = "00000000-0000-4000-8000-0000000000ab";
const creator = createMockUser({ id: USER_ID, companyId: COMPANY_ID });
const now = new Date("2026-11-13T10:00:00.000Z");
const token = incomingWebhookToken(HOOK_ID, 1, SECRET);

const completed = (recordId: string) => ({
  ok: true,
  data: { status: "completed", refs: [{ typeId: TYPE_ID, recordId }], schemaRevision: 3 },
});
const failure = (code: string) => ({
  ok: false,
  error: { issues: [{ code: "custom", path: [], params: { error: code } }] },
});

type Setup = {
  webhook?: Record<string, unknown>;
  company?: Record<string, unknown>;
  planAllows?: boolean;
  creatorActive?: boolean;
  burst?: number;
  visitorBurst?: number;
  limiters?: { webhook: TokenBucketRateLimiter; visitor: TokenBucketRateLimiter };
  queryMatch?: { ref: { typeId: string; recordId: string }; version: number } | null;
  queryResult?: unknown;
  identityOwner?: { ref: { typeId: string; recordId: string } } | null;
  clock?: Date;
};

function setup(options: Setup = {}) {
  const webhook = {
    id: HOOK_ID,
    companyId: COMPANY_ID,
    typeId: TYPE_ID,
    name: "Website signups",
    createdById: USER_ID,
    enabled: true,
    tokenVersion: 1,
    signingSecret: null,
    signatureHeader: "x-signature",
    mapping: createMapping(),
    samplePayload: null,
    lastReceivedAt: null,
    createdAt: now,
    updatedAt: now,
    company: { deletingAt: null, ...options.company },
    ...options.webhook,
  };
  const via: unknown[] = [];
  const tenant = {
    run: (_id: string, read: () => Promise<unknown>, unavailable: () => Promise<unknown>, attribution: unknown) => {
      via.push(attribution);
      return options.creatorActive === false ? unavailable() : runWithTenant(creator, read);
    },
  };
  const repo = { recordDelivery: vi.fn(() => Promise.resolve({ id: "delivery-1" })) };
  const records = {
    getModel: vi.fn(() => Promise.resolve(createModel())),
    getIdentityOwnersCompanyWide: vi.fn(() =>
      Promise.resolve(
        options.identityOwner ? [{ ...options.identityOwner, channelClass: "email", value: "x", identityId: "i" }] : [],
      ),
    ),
    getRecordCompanyWide: vi.fn(() => Promise.resolve({ version: 4 })),
  };
  const query = {
    invoke: vi.fn(() =>
      Promise.resolve(
        options.queryResult ?? {
          ok: true,
          data: {
            records: options.queryMatch ? [options.queryMatch] : [],
            total: 0,
            page: 1,
            pageSize: 1,
            schemaRevision: 3,
          },
        },
      ),
    ),
  };
  const writes: Array<{ idempotencyKey: string; expectedRevision: number; mutation: Record<string, unknown> }> = [];
  const writer = {
    invoke: vi.fn((input: { idempotencyKey: string; expectedRevision: number; mutation: Record<string, unknown> }) => {
      writes.push(input);
      return Promise.resolve(completed(RECORD_ID));
    }),
  };
  const events = { publish: vi.fn(() => Promise.resolve()) };
  const plans = { deliversWebhooks: vi.fn(() => Promise.resolve(options.planAllows ?? true)) };
  const limiters = options.limiters ?? {
    webhook: new TokenBucketRateLimiter(options.burst ?? 1_000, 60_000),
    visitor: new TokenBucketRateLimiter(options.visitorBurst ?? 1_000, 60_000),
  };
  const engine = new IncomingWebhookEngine(records as never, query as never, writer as never);
  const interactor = new ReceiveIncomingWebhookInteractor(
    { findWebhookUnscoped: vi.fn((id: string) => Promise.resolve(id === HOOK_ID ? webhook : null)) },
    repo as never,
    tenant as never,
    engine,
    events as never,
    plans as never,
    limiters,
    { authSecret: SECRET },
    () => options.clock ?? now,
  );
  return { interactor, repo, records, query, writer, writes, events, plans, via };
}

function request(body: unknown, headers: Record<string, string> = {}, overrides: Record<string, unknown> = {}) {
  const bytes =
    body instanceof Uint8Array
      ? body
      : new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  return {
    token,
    readBody: () => Promise.resolve<Uint8Array | null>(bytes),
    header: (name: string) => headers[name.toLowerCase()] ?? null,
    visitor: "visitor-1",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ReceiveIncomingWebhookInteractor", () => {
  it("creates a record as the endpoint's member, logs the delivery and emits webhook.received", async () => {
    const { interactor, writes, repo, events, via } = setup();

    const result = await interactor.invoke(request(PAYLOAD));

    expect(result).toEqual({ status: 201, body: { ok: true, outcome: "created", recordId: RECORD_ID } });
    expect(writes[0].mutation).toMatchObject({ action: "create", typeId: TYPE_ID });
    expect(writes[0].idempotencyKey).toMatch(/^webhook:/u);
    expect(via).toEqual([{ kind: "incomingWebhook", name: "Website signups" }]);
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        webhookId: HOOK_ID,
        outcome: "created",
        statusCode: 201,
        recordId: RECORD_ID,
        payload: PAYLOAD,
      }),
    );
    expect(events.publish).toHaveBeenCalledWith(
      DomainEvent.WEBHOOK_RECEIVED,
      {
        entityId: "delivery-1",
        payload: {
          webhookId: HOOK_ID,
          webhookName: "Website signups",
          typeId: TYPE_ID,
          deliveryId: "delivery-1",
          outcome: "created",
          recordId: RECORD_ID,
        },
      },
      { systemCompanyId: COMPANY_ID },
    );
  });

  it("uses the sender's Idempotency-Key so a retried request cannot create twice", async () => {
    const { interactor, writes } = setup();

    await interactor.invoke(request(PAYLOAD, { "idempotency-key": "order-4711-attempt" }));

    expect(writes[0].idempotencyKey).toBe(`webhook:${HOOK_ID}:order-4711-attempt`);
  });

  it("ignores an Idempotency-Key that is too short to be one", async () => {
    const { interactor, writes } = setup();

    await interactor.invoke(request(PAYLOAD, { "idempotency-key": "1" }));

    expect(writes[0].idempotencyKey).toMatch(/^webhook:[0-9a-f-]{36}$/u);
  });

  describe("signature", () => {
    const signed = { webhook: { signingSecret: "shared-secret", signatureHeader: "x-hub-signature-256" } };

    it("refuses a request without a valid signature and logs it without the body", async () => {
      const { interactor, repo, writer } = setup(signed);

      const missing = await interactor.invoke(request(PAYLOAD));
      const wrong = await interactor.invoke(request(PAYLOAD, { "x-hub-signature-256": "sha256=" + "0".repeat(64) }));

      expect(missing).toEqual({ status: 401, body: { ok: false, error: "signature" } });
      expect(wrong.status).toBe(401);
      expect(writer.invoke).not.toHaveBeenCalled();
      expect(repo.recordDelivery).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: "rejected_signature", statusCode: 401, payload: null }),
      );
    });

    const nowSeconds = Math.floor(now.getTime() / 1000);
    const timestamped = (value: string | Uint8Array, signedAt = nowSeconds) => ({
      "x-hub-signature-256": incomingWebhookSignatureHeader("shared-secret", signedAt, value),
    });
    const bodyOnly = (value: string | Uint8Array) => ({
      "x-hub-signature-256": `sha256=${incomingWebhookBodyOnlySignature("shared-secret", value)}`,
    });

    it("accepts a timestamped signature of the raw body in the configured header", async () => {
      const { interactor } = setup(signed);
      const body = JSON.stringify(PAYLOAD);

      const result = await interactor.invoke(request(body, timestamped(body)));

      expect(result.status).toBe(201);
    });

    it("refuses a timestamped signature whose body was changed after signing", async () => {
      const { interactor, writer } = setup(signed);
      const body = JSON.stringify(PAYLOAD);
      const changed = JSON.stringify({ ...PAYLOAD, data: { ...PAYLOAD.data, name: "Mallory" } });

      const result = await interactor.invoke(request(changed, timestamped(body)));

      expect(result).toEqual({ status: 401, body: { ok: false, error: "signature" } });
      expect(writer.invoke).not.toHaveBeenCalled();
    });

    it.each([
      ["signed more than five minutes ago", -301],
      ["signed more than five minutes ahead", 301],
    ])("refuses a correctly signed request %s, so a captured request cannot be sent again", async (_name, offset) => {
      const { interactor, repo, writer } = setup(signed);
      const body = JSON.stringify(PAYLOAD);

      const result = await interactor.invoke(request(body, timestamped(body, nowSeconds + offset)));

      expect(result).toEqual({ status: 401, body: { ok: false, error: "signature_timestamp_out_of_range" } });
      expect(writer.invoke).not.toHaveBeenCalled();
      expect(repo.recordDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          outcome: "rejected_signature",
          statusCode: 401,
          message: "signature_timestamp_out_of_range",
          payload: null,
        }),
      );
    });

    it("refuses the same signed request once it is older than five minutes", async () => {
      const body = JSON.stringify(PAYLOAD);
      const headers = timestamped(body);
      const first = setup(signed);
      const later = setup({ ...signed, clock: new Date(now.getTime() + 6 * 60_000) });

      expect((await first.interactor.invoke(request(body, headers))).status).toBe(201);
      expect(await later.interactor.invoke(request(body, headers))).toEqual({
        status: 401,
        body: { ok: false, error: "signature_timestamp_out_of_range" },
      });
      expect(later.writer.invoke).not.toHaveBeenCalled();
    });

    it("still accepts the body-only signature before 1 April 2027", async () => {
      const { interactor } = setup({ ...signed, clock: new Date("2027-03-31T23:59:59.000Z") });
      const body = JSON.stringify(PAYLOAD);

      const result = await interactor.invoke(request(body, bodyOnly(body)));

      expect(result.status).toBe(201);
    });

    it("refuses the body-only signature from 1 April 2027 and asks for a timestamp", async () => {
      const { interactor, writer, repo } = setup({ ...signed, clock: new Date("2027-04-01T00:00:00.000Z") });
      const body = JSON.stringify(PAYLOAD);

      const result = await interactor.invoke(request(body, bodyOnly(body)));

      expect(result).toEqual({ status: 401, body: { ok: false, error: "signature_timestamp_required" } });
      expect(writer.invoke).not.toHaveBeenCalled();
      expect(repo.recordDelivery).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: "rejected_signature", message: "signature_timestamp_required" }),
      );
    });

    const json = JSON.stringify({ data: { name: "Ada" } });
    const encoder = new TextEncoder();
    const bytes = (...chunks: Array<string | number[]>) =>
      new Uint8Array(chunks.flatMap((chunk) => (typeof chunk === "string" ? [...encoder.encode(chunk)] : chunk)));
    it.each([
      ["a byte order mark", bytes([0xef, 0xbb, 0xbf], json)],
      ["a byte that is not valid UTF-8", bytes('{"data":{"name":"Ada ', [0xff], '"}}')],
    ])("verifies the signature over the raw bytes of a body with %s", async (_name, raw) => {
      const signature = (value: string | Uint8Array) => timestamped(value);
      const accepted = setup(signed);
      const refused = setup(signed);

      expect((await accepted.interactor.invoke(request(raw, signature(raw)))).status).toBe(201);
      expect((await refused.interactor.invoke(request(raw, signature(new TextDecoder().decode(raw))))).status).toBe(
        401,
      );
      expect(refused.writer.invoke).not.toHaveBeenCalled();
    });
  });

  it("logs the byte size of the raw body, not of its decoded text", async () => {
    const { interactor, repo } = setup();
    const encoder = new TextEncoder();
    const raw = new Uint8Array([...encoder.encode('{"data":{"name":"Ada '), 0xff, ...encoder.encode('"}}')]);

    await interactor.invoke(request(raw));

    expect(repo.recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ payloadBytes: raw.byteLength }));
  });

  it.each([
    ["a body that is not JSON", "not json"],
    ["a JSON array", "[1,2]"],
    ["a JSON scalar", "42"],
  ])("refuses %s", async (_name, body) => {
    const { interactor, repo, writer } = setup();

    expect(await interactor.invoke(request(body))).toEqual({
      status: 400,
      body: { ok: false, error: "payload_invalid" },
    });
    expect(writer.invoke).not.toHaveBeenCalled();
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "rejected_payload", statusCode: 400 }),
    );
  });

  it("refuses a body over the size limit and does not store it", async () => {
    const { interactor, repo } = setup();
    const big = JSON.stringify({ data: { name: "x".repeat(INCOMING_WEBHOOK_LIMITS.maxBodyBytes) } });

    expect(await interactor.invoke(request(big))).toEqual({
      status: 413,
      body: { ok: false, error: "payload_too_large" },
    });
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "rejected_limit", statusCode: 413, payload: null }),
    );
  });

  it("answers 413 without logging when the reader gives up on an oversize body", async () => {
    const { interactor, repo, writer } = setup();

    expect(await interactor.invoke({ ...request(PAYLOAD), readBody: () => Promise.resolve(null) })).toEqual({
      status: 413,
      body: { ok: false, error: "payload_too_large" },
    });
    expect(repo.recordDelivery).not.toHaveBeenCalled();
    expect(writer.invoke).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown endpoint", { token: incomingWebhookToken("00000000-0000-4000-8000-0000000000ff", 1, SECRET) }],
    ["a malformed token", { token: "nope" }],
    ["a token signed with another secret", { token: incomingWebhookToken(HOOK_ID, 1, "other") }],
  ])("does not read the body for %s", async (_name, overrides) => {
    const { interactor } = setup();
    const readBody = vi.fn(() => Promise.resolve<Uint8Array | null>(new TextEncoder().encode("{}")));

    await interactor.invoke({ ...request(PAYLOAD, {}, overrides), readBody });

    expect(readBody).not.toHaveBeenCalled();
  });

  it("does not read the body once the endpoint is rate limited", async () => {
    const { interactor } = setup({ burst: 1 });
    await interactor.invoke(request(PAYLOAD));
    const readBody = vi.fn(() => Promise.resolve<Uint8Array | null>(new TextEncoder().encode("{}")));

    const result = await interactor.invoke({ ...request(PAYLOAD), readBody });

    expect(result.status).toBe(429);
    expect(readBody).not.toHaveBeenCalled();
  });

  it("stores no body in the log above its size limit", async () => {
    const { interactor, repo } = setup();
    const large = { data: { ...PAYLOAD.data, unmapped: "n".repeat(INCOMING_WEBHOOK_LIMITS.storedPayloadBytes) } };

    const result = await interactor.invoke(request(large));

    expect(result.status).toBe(201);
    expect(repo.recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ payload: null }));
  });

  it("refuses a workspace whose plan has no webhooks", async () => {
    const { interactor, writer, repo } = setup({ planAllows: false });

    expect(await interactor.invoke(request(PAYLOAD))).toEqual({ status: 403, body: { ok: false, error: "plan" } });
    expect(writer.invoke).not.toHaveBeenCalled();
    expect(repo.recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ outcome: "rejected_plan" }));
  });

  it.each([
    ["an unknown endpoint", { token: incomingWebhookToken("00000000-0000-4000-8000-0000000000ff", 1, SECRET) }, {}],
    ["a malformed token", { token: "nope" }, {}],
    ["a rotated url", { token: incomingWebhookToken(HOOK_ID, 1, SECRET) }, { webhook: { tokenVersion: 2 } }],
    ["a token signed with another secret", { token: incomingWebhookToken(HOOK_ID, 1, "other") }, {}],
    ["an endpoint that is turned off", {}, { webhook: { enabled: false } }],
    ["a workspace being deleted", {}, { company: { deletingAt: now } }],
    ["a creator who left", {}, { creatorActive: false }],
  ])("answers 404 for %s and logs nothing", async (_name, overrides, options) => {
    const { interactor, repo, writer } = setup(options as Setup);

    expect(await interactor.invoke(request(PAYLOAD, {}, overrides))).toEqual({
      status: 404,
      body: { ok: false, error: "not_found" },
    });
    expect(repo.recordDelivery).not.toHaveBeenCalled();
    expect(writer.invoke).not.toHaveBeenCalled();
  });

  it("limits the requests per endpoint and says when to retry", async () => {
    const { interactor } = setup({ burst: 2 });

    const statuses = [];
    for (let attempt = 0; attempt < 3; attempt += 1) statuses.push((await interactor.invoke(request(PAYLOAD))).status);

    expect(statuses).toEqual([201, 201, 429]);
    const limited = await interactor.invoke(request(PAYLOAD));
    expect(limited).toMatchObject({
      status: 429,
      body: { error: "rate_limited" },
      retryAfterSeconds: expect.any(Number),
    });
  });

  it.each([
    ["a rotated url", { webhook: { tokenVersion: 2 } }, {}],
    ["a token signed with another secret", {}, { token: incomingWebhookToken(HOOK_ID, 1, "other") }],
  ])("does not spend the endpoint's allowance on requests with %s", async (_name, options, overrides) => {
    const limiters = {
      webhook: new TokenBucketRateLimiter(2, 60_000),
      visitor: new TokenBucketRateLimiter(1_000, 60_000),
    };
    const refused = setup({ ...(options as Setup), limiters });
    const sender = setup({ limiters });
    for (let attempt = 0; attempt < 5; attempt += 1)
      expect((await refused.interactor.invoke(request(PAYLOAD, {}, overrides))).status).toBe(404);

    const statuses = [];
    for (let attempt = 0; attempt < 3; attempt += 1)
      statuses.push((await sender.interactor.invoke(request(PAYLOAD))).status);

    expect(statuses).toEqual([201, 201, 429]);
  });

  it("still limits the requests of one visitor before the token is checked", async () => {
    const { interactor } = setup({ visitorBurst: 2 });
    const unknown = { token: incomingWebhookToken("00000000-0000-4000-8000-0000000000ff", 1, SECRET) };

    const statuses = [];
    for (let attempt = 0; attempt < 3; attempt += 1)
      statuses.push((await interactor.invoke(request(PAYLOAD, {}, unknown))).status);

    expect(statuses).toEqual([404, 404, 429]);
  });

  it("lists the paths that failed when the body does not fit the mapping", async () => {
    const { interactor, repo } = setup();

    const result = await interactor.invoke(request({ data: { name: "", size: "many" } }));

    expect(result).toEqual({ status: 422, body: { ok: false, error: "payload_invalid" } });
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "rejected_payload",
        statusCode: 422,
        message: "data.name:required, data.size:invalid",
      }),
    );
  });

  it.each([
    ["a null character", "Ada\u0000Lovelace"],
    ["a lone surrogate", "Ada\udc00Lovelace"],
  ])("refuses a body with %s in a value as rejected_payload without storing it", async (_label, name) => {
    const { interactor, repo, writer } = setup();

    const result = await interactor.invoke(request({ data: { name, unmapped: { note: name } } }));

    expect(result).toEqual({ status: 400, body: { ok: false, error: "payload_invalid" } });
    expect(writer.invoke).not.toHaveBeenCalled();
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "rejected_payload",
        statusCode: 400,
        message: "data.name:invalid_characters, data.unmapped.note:invalid_characters",
        payload: null,
      }),
    );
  });

  it("refuses a boolean value it cannot read as rejected_payload instead of storing false", async () => {
    const { interactor, repo, writer } = setup({
      webhook: {
        mapping: createMapping({
          fields: [
            { path: "data.name", fieldId: NAME_FIELD },
            { path: "data.agree", fieldId: "00000000-0000-4000-8000-0000000000e4" },
          ],
        }),
      },
    });

    const result = await interactor.invoke(request({ data: { name: "Ada", agree: "maybe" } }));

    expect(result).toEqual({ status: 422, body: { ok: false, error: "payload_invalid" } });
    expect(writer.invoke).not.toHaveBeenCalled();
    expect(repo.recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "rejected_payload", message: "data.agree:invalid" }),
    );
  });

  describe("upsert", () => {
    it("updates the record found by the match field", async () => {
      const { interactor, writes, events } = setup({
        webhook: { mapping: createMapping({ mode: "upsert", matchFieldId: NAME_FIELD }) },
        queryMatch: { ref: { typeId: TYPE_ID, recordId: EXISTING_ID }, version: 6 },
      });

      const result = await interactor.invoke(request(PAYLOAD));

      expect(result).toEqual({ status: 200, body: { ok: true, outcome: "updated", recordId: EXISTING_ID } });
      expect(writes[0].mutation).toMatchObject({
        action: "update",
        ref: { typeId: TYPE_ID, recordId: EXISTING_ID },
        expectedVersion: 6,
      });
      expect(events.publish).toHaveBeenCalledWith(
        DomainEvent.WEBHOOK_RECEIVED,
        expect.objectContaining({ payload: expect.objectContaining({ outcome: "updated", recordId: EXISTING_ID }) }),
        expect.anything(),
      );
    });

    it("creates a record when nothing matches", async () => {
      const { interactor, writes, query } = setup({
        webhook: { mapping: createMapping({ mode: "upsert", matchFieldId: NAME_FIELD }) },
        queryMatch: null,
      });

      const result = await interactor.invoke(request(PAYLOAD));

      expect(result.status).toBe(201);
      expect(writes[0].mutation).toMatchObject({ action: "create" });
      expect(query.invoke).toHaveBeenCalledWith(
        expect.objectContaining({
          typeId: TYPE_ID,
          filters: [{ fieldId: NAME_FIELD, operator: "eq", value: { kind: "text", value: "Ada Lovelace" } }],
        }),
      );
    });

    it("fails with 422 and logs the lookup error instead of creating a duplicate when the lookup fails", async () => {
      const { interactor, writer, repo, events } = setup({
        webhook: { mapping: createMapping({ mode: "upsert", matchFieldId: NAME_FIELD }) },
        queryResult: failure(CustomErrorCode.recordSchemaChanged),
      });

      const result = await interactor.invoke(request(PAYLOAD));

      expect(result).toEqual({ status: 422, body: { ok: false, error: "lookup_failed" } });
      expect(writer.invoke).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
      expect(repo.recordDelivery).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          outcome: "failed",
          statusCode: 422,
          message: `lookup: ${CustomErrorCode.recordSchemaChanged}`,
          recordId: null,
        }),
      );
    });

    it("matches a person by the email identity", async () => {
      const { interactor, writes, records } = setup({
        webhook: {
          mapping: createMapping({
            mode: "upsert",
            matchFieldId: CONTACT_FIELD,
            fields: [
              { path: "email", fieldId: CONTACT_FIELD },
              { path: "name", fieldId: NAME_FIELD },
            ],
          }),
        },
        identityOwner: { ref: { typeId: TYPE_ID, recordId: EXISTING_ID } },
      });

      const result = await interactor.invoke(request({ email: "Ada@Example.com", name: "Ada" }));

      expect(result).toMatchObject({ status: 200, body: { outcome: "updated", recordId: EXISTING_ID } });
      expect(records.getRecordCompanyWide).toHaveBeenCalledWith({ typeId: TYPE_ID, recordId: EXISTING_ID });
      expect(writes[0].mutation).toMatchObject({ action: "update", expectedVersion: 4 });
      expect(writes[0].mutation).not.toHaveProperty("identities");
    });
  });

  describe("record engine failures", () => {
    it.each([
      [CustomErrorCode.recordIdempotencyConflict, 409, "conflict", "rejected_payload"],
      [CustomErrorCode.recordVersionChanged, 409, "conflict", "rejected_payload"],
      [CustomErrorCode.recordValueInvalid, 422, "payload_invalid", "rejected_payload"],
      [CustomErrorCode.recordWritePaused, 500, "failed", "failed"],
    ])("maps %s to HTTP %s", async (code, status, error, outcome) => {
      const { interactor, writer, repo, events } = setup();
      writer.invoke.mockResolvedValueOnce(failure(code) as never);

      expect(await interactor.invoke(request(PAYLOAD))).toEqual({ status, body: { ok: false, error } });
      expect(repo.recordDelivery).toHaveBeenCalledWith(
        expect.objectContaining({ outcome, statusCode: status, message: code }),
      );
      expect(events.publish).not.toHaveBeenCalled();
    });
  });

  it("answers 404 and logs a failure when the list of the endpoint is gone", async () => {
    const { interactor, records, repo } = setup();
    records.getModel.mockResolvedValueOnce(createModel({ types: [] }));

    expect(await interactor.invoke(request(PAYLOAD))).toEqual({ status: 404, body: { ok: false, error: "list" } });
    expect(repo.recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ outcome: "failed", statusCode: 404 }));
  });

  it("does not fail the request when the event cannot be published", async () => {
    const { interactor, events } = setup();
    events.publish.mockRejectedValueOnce(new Error("event log down") as never);

    expect((await interactor.invoke(request(PAYLOAD))).status).toBe(201);
  });
});
