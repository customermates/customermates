import type { NextRequest } from "next/server";

import { NextResponse } from "next/server";

import { z } from "zod";

import { getProcessStripeWebhookInteractor } from "@/core/di";
import { env } from "@/env";
import { verifyStripeSignature } from "@/ee/subscription/stripe-webhook-signature";
import { isStripeSubscriptionId } from "@/ee/subscription/stripe-subscription";

const SUBSCRIPTION_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);
const PAYMENT_EVENTS = new Set(["invoice.paid", "invoice.payment_failed", "invoice.payment_action_required"]);

const ExpandableId = z
  .union([z.string(), z.looseObject({ id: z.string() })])
  .nullish()
  .catch(null)
  .transform((value) => (typeof value === "string" ? value : (value?.id ?? null)));

const Metadata = z.record(z.string(), z.string()).nullish().catch(null);

const EventSchema = z.looseObject({
  id: z.string().min(1),
  type: z.string().min(1),
  livemode: z.boolean(),
  data: z.looseObject({
    object: z.looseObject({
      object: z.string().nullish().catch(null),
      id: z.string().nullish().catch(null),
      mode: z.string().nullish().catch(null),
      subscription: ExpandableId,
      metadata: Metadata,
      parent: z
        .looseObject({
          subscription_details: z.looseObject({ subscription: ExpandableId, metadata: Metadata }).nullish().catch(null),
        })
        .nullish()
        .catch(null),
    }),
  }),
});

type StripeEvent = z.infer<typeof EventSchema>;

function parsedJson(body: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(body) };
  } catch {
    return null;
  }
}

function expectsLiveEvents(secretKey: string): boolean {
  return secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_");
}

function claimOf(metadata: Record<string, string> | null | undefined) {
  const companyId = metadata?.company_id?.trim();
  if (!companyId || companyId.length > 200) return null;
  const signature = metadata?.company_signature;
  return { companyId, signature: typeof signature === "string" ? signature.slice(0, 200) : null };
}

function subscriptionReference(event: StripeEvent) {
  const object = event.data.object;
  if (event.type === "checkout.session.completed") {
    if (object.mode !== "subscription") return null;
    return { kind: "subscription" as const, id: object.subscription, metadata: object.metadata };
  }
  if (event.type.startsWith("customer.subscription."))
    return { kind: "subscription" as const, id: object.id ?? null, metadata: object.metadata };

  const details = object.parent?.subscription_details;
  return { kind: "payment" as const, id: details?.subscription ?? object.subscription, metadata: details?.metadata };
}

export async function POST(request: NextRequest) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  const secretKey = env.STRIPE_SECRET_KEY;
  if (env.APP_MODE !== "cloud" || !secret || !secretKey)
    return NextResponse.json({ error: "Not found" }, { status: 404 });

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 401 });

  const body = await request.text();
  if (!verifyStripeSignature({ secret, payload: body, header: signature }))
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const json = parsedJson(body);
  if (!json) return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });

  const parsed = EventSchema.safeParse(json.value);
  if (!parsed.success) return NextResponse.json({ ignored: true });
  const event = parsed.data;

  if (event.livemode !== expectsLiveEvents(secretKey)) return NextResponse.json({ ignored: true });
  if (!SUBSCRIPTION_EVENTS.has(event.type) && !PAYMENT_EVENTS.has(event.type))
    return NextResponse.json({ ignored: true });

  const reference = subscriptionReference(event);
  if (!reference || !isStripeSubscriptionId(reference.id)) return NextResponse.json({ ignored: true });

  const outcome = await getProcessStripeWebhookInteractor().invoke({
    kind: reference.kind,
    eventType: event.type,
    subscriptionId: reference.id,
    claim: claimOf(reference.metadata),
  });
  if (outcome === "deferred") return NextResponse.json({ deferred: true }, { status: 503 });
  if (outcome === "refused") return NextResponse.json({ refused: true });
  if (outcome === "ignored") return NextResponse.json({ ignored: true });

  return NextResponse.json({ success: true });
}
