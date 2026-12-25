import type { PublicTenant } from "@/core/network/public-tenant";
import type { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import type { EventService } from "@/features/event/event.service";
import type { PlanLimitsService } from "@/ee/subscription/plan-limits.service";
import type { IncomingWebhookEngine } from "./incoming-webhook-engine";
import type { IncomingWebhookLookup, IncomingWebhookLookupRepo } from "./incoming-webhook-lookup.repo";
import type { IncomingWebhookRepo } from "./incoming-webhook.repo";
import type { IncomingWebhookOutcome, IncomingWebhookReceiveResult } from "./incoming-webhook.schema";

import { randomUUID } from "node:crypto";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { findMalformedText, type MalformedText } from "@/core/validation/text-input-guard";
import { admitAll } from "@/core/network/public-access";
import * as ErrorReporter from "@/core/observability/server";
import { DomainEvent } from "@/features/event/domain-events";
import { eventVia } from "@/core/types/event-via";
import { isJsonObject } from "@/core/utils/json-object";

import { parseIncomingMapping } from "./incoming-webhook-dto";
import { checkIncomingWebhookSignature } from "./incoming-webhook-signature";
import { incomingWebhookIdFromToken, incomingWebhookTokenValid } from "./incoming-webhook-token";
import { INCOMING_WEBHOOK_LIMITS } from "./incoming-webhook.schema";

export type IncomingWebhookRequest = {
  token: string;
  readBody: () => Promise<Uint8Array | null>;
  header: (name: string) => string | null;
  visitor?: string | null;
};

export type IncomingWebhookLimiters = { webhook: TokenBucketRateLimiter; visitor: TokenBucketRateLimiter };

type Settings = { authSecret: string | undefined };

type Parsed = { ok: true; value: unknown } | { ok: false };

const NOT_FOUND: IncomingWebhookReceiveResult = { status: 404, body: { ok: false, error: "not_found" } };
const PAYLOAD_TOO_LARGE: IncomingWebhookReceiveResult = {
  status: 413,
  body: { ok: false, error: "payload_too_large" },
};

function malformedTextMessage(malformed: MalformedText[]): string {
  const printable = (part: string | number) => String(part).replaceAll("\u0000", "").toWellFormed();
  return malformed
    .map(({ path }) => `${path.map(printable).join(".") || "payload"}:invalid_characters`)
    .join(", ")
    .slice(0, 500);
}

const SIGNATURE_ERRORS = {
  invalid: "signature",
  timestamp_out_of_range: "signature_timestamp_out_of_range",
  timestamp_required: "signature_timestamp_required",
} as const;

function parseBody(body: string): Parsed {
  try {
    const value: unknown = JSON.parse(body);
    return isJsonObject(value) ? { ok: true, value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

@SystemInteractor
export class ReceiveIncomingWebhookInteractor {
  constructor(
    private lookup: IncomingWebhookLookupRepo,
    private repo: IncomingWebhookRepo,
    private tenant: PublicTenant,
    private engine: IncomingWebhookEngine,
    private events: Pick<EventService, "publish">,
    private plans: Pick<PlanLimitsService, "deliversWebhooks">,
    private limiters: IncomingWebhookLimiters,
    private settings: Settings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async invoke(request: IncomingWebhookRequest): Promise<IncomingWebhookReceiveResult> {
    const id = incomingWebhookIdFromToken(request.token);
    if (!id) return NOT_FOUND;
    const visitorBlocked = this.rateLimited([
      [this.limiters.visitor, request.visitor ? `visitor:${request.visitor}` : null],
    ]);
    if (visitorBlocked) return visitorBlocked;

    const webhook = await this.lookup.findWebhookUnscoped(id);
    if (
      !webhook ||
      !webhook.enabled ||
      webhook.company.deletingAt ||
      !incomingWebhookTokenValid(request.token, id, webhook.tokenVersion, this.settings.authSecret)
    )
      return NOT_FOUND;
    const webhookBlocked = this.rateLimited([[this.limiters.webhook, `webhook:${id}`]]);
    if (webhookBlocked) return webhookBlocked;

    return this.tenant.run(
      webhook.createdById,
      () => this.process(webhook, request),
      () => Promise.resolve(NOT_FOUND),
      eventVia("incomingWebhook", webhook.name),
    );
  }

  private rateLimited(limiters: Parameters<typeof admitAll>[0]): IncomingWebhookReceiveResult | null {
    const limited = admitAll(limiters);
    return limited
      ? { status: 429, body: { ok: false, error: "rate_limited" }, retryAfterSeconds: limited.retryAfterSeconds }
      : null;
  }

  private async log(
    webhook: IncomingWebhookLookup,
    outcome: IncomingWebhookOutcome,
    statusCode: number,
    message: string | null,
    bytes: number,
    payload: unknown,
    recordId: string | null = null,
  ): Promise<string> {
    const { id } = await this.repo.recordDelivery({
      webhookId: webhook.id,
      outcome,
      statusCode,
      message,
      recordId,
      payloadBytes: bytes,
      payload: bytes <= INCOMING_WEBHOOK_LIMITS.storedPayloadBytes ? payload : null,
    });
    return id;
  }

  private async rejected(
    webhook: IncomingWebhookLookup,
    outcome: IncomingWebhookOutcome,
    status: number,
    error: string,
    bytes: number,
    payload: unknown = null,
  ): Promise<IncomingWebhookReceiveResult> {
    await this.log(webhook, outcome, status, error, bytes, payload);
    return { status, body: { ok: false, error } };
  }

  private async process(
    webhook: IncomingWebhookLookup,
    request: IncomingWebhookRequest,
  ): Promise<IncomingWebhookReceiveResult> {
    const raw = await request.readBody();
    if (raw === null) return PAYLOAD_TOO_LARGE;
    const bytes = raw.byteLength;
    if (!(await this.plans.deliversWebhooks(webhook.companyId)))
      return this.rejected(webhook, "rejected_plan", 403, "plan", bytes);
    if (bytes > INCOMING_WEBHOOK_LIMITS.maxBodyBytes)
      return this.rejected(webhook, "rejected_limit", 413, "payload_too_large", bytes);
    if (webhook.signingSecret) {
      const header = request.header(webhook.signatureHeader);
      const signature = checkIncomingWebhookSignature(webhook.signingSecret, raw, header, this.now());
      if (signature !== "valid")
        return this.rejected(webhook, "rejected_signature", 401, SIGNATURE_ERRORS[signature], bytes);
    }
    const parsed = parseBody(new TextDecoder().decode(raw));
    const mapping = parseIncomingMapping(webhook.mapping);
    if (!parsed.ok || !mapping) return this.rejected(webhook, "rejected_payload", 400, "payload_invalid", bytes);
    const malformed = findMalformedText(parsed.value);
    if (malformed.length > 0) {
      await this.log(webhook, "rejected_payload", 400, malformedTextMessage(malformed), bytes, null);
      return { status: 400, body: { ok: false, error: "payload_invalid" } };
    }

    const plan = await this.engine.plan({ typeId: webhook.typeId, mapping }, parsed.value);
    if (!plan.ok && plan.reason === "unavailable") return this.rejected(webhook, "failed", 404, "list", bytes);
    if (!plan.ok && plan.reason === "lookup") {
      await this.log(webhook, "failed", 422, plan.message, bytes, parsed.value);
      return { status: 422, body: { ok: false, error: "lookup_failed" } };
    }
    if (!plan.ok) {
      const bad = plan.values.filter((value) => value.error).map((value) => `${value.path}:${value.error}`);
      await this.log(webhook, "rejected_payload", 422, bad.join(", ").slice(0, 500), bytes, parsed.value);
      return { status: 422, body: { ok: false, error: "payload_invalid" } };
    }

    const sent = request.header("idempotency-key")?.trim();
    const key = sent && sent.length >= 8 ? `webhook:${webhook.id}:${sent.slice(0, 100)}` : `webhook:${randomUUID()}`;
    const applied = await this.engine.apply(plan, key);
    if (!applied.ok) return this.failed(webhook, applied, bytes, parsed.value);

    const outcome = applied.operation === "update" ? "updated" : "created";
    const deliveryId = await this.log(
      webhook,
      outcome,
      outcome === "created" ? 201 : 200,
      null,
      bytes,
      parsed.value,
      applied.recordId,
    );
    await this.events
      .publish(
        DomainEvent.WEBHOOK_RECEIVED,
        {
          entityId: deliveryId,
          payload: {
            webhookId: webhook.id,
            webhookName: webhook.name,
            typeId: webhook.typeId,
            deliveryId,
            outcome,
            recordId: applied.recordId,
          },
        },
        { systemCompanyId: webhook.companyId },
      )
      .catch((error: unknown) => {
        ErrorReporter.captureException(error, {
          tags: { kind: "webhook-received-event", companyId: webhook.companyId },
        });
      });
    return {
      status: outcome === "created" ? 201 : 200,
      body: { ok: true, outcome, ...(applied.recordId ? { recordId: applied.recordId } : {}) },
    };
  }

  private async failed(
    webhook: IncomingWebhookLookup,
    applied: { reason: "conflict" | "invalid" | "failed"; message: string },
    bytes: number,
    payload: unknown,
  ): Promise<IncomingWebhookReceiveResult> {
    const status = applied.reason === "conflict" ? 409 : applied.reason === "invalid" ? 422 : 500;
    const outcome = applied.reason === "failed" ? "failed" : "rejected_payload";
    await this.log(webhook, outcome, status, applied.message, bytes, payload);
    return { status, body: { ok: false, error: applied.reason === "invalid" ? "payload_invalid" : applied.reason } };
  }
}
