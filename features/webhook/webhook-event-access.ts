import type { EventLog } from "@/generated/prisma";
import type { RecordReaderAccess } from "@/features/records/record-recipient-reader";
import type { WebhookOwnerPauseReason } from "./webhook.schema";

import { Resource } from "@/generated/prisma";

import { WEBHOOK_EVENTS } from "./webhook-event-registry";
import { WEBHOOK_PAUSE_REASON_OWNER_ACCESS_LOST, WEBHOOK_PAUSE_REASON_OWNER_INACTIVE } from "./webhook-pause-reason";

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export type WebhookEventData = "records" | typeof Resource.inboxMessages | typeof Resource.routines;

export function webhookEventData(event: string): WebhookEventData | null {
  if (event.startsWith("record.") || event === "form.submitted" || event === "webhook.received") return "records";
  if (event.startsWith("messaging.") || event === "booking.changed") return Resource.inboxMessages;
  if (event.startsWith("automation.")) return Resource.routines;
  return null;
}

const EVENTS_FROM_ANY_LIST = new Set(["form.submitted", "webhook.received"]);

export function canSubscribeToWebhookEvent(event: string, access: RecordReaderAccess): boolean {
  const data = webhookEventData(event);
  if (data === null) return false;
  if (data === Resource.inboxMessages) return access.readsAllOfSystem(data);
  if (data !== "records") return access.canReadSystem(data);
  if (EVENTS_FROM_ANY_LIST.has(event)) return access.readsEveryList || access.readsAllRecordsOfEveryList;
  return access.readsEveryList || access.readableTypeIds.size > 0;
}

export function readableWebhookEvents(access: RecordReaderAccess): WebhookEvent[] {
  return WEBHOOK_EVENTS.filter((event) => canSubscribeToWebhookEvent(event, access));
}

function payloadTypeId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const typeId = (payload as Record<string, unknown>).typeId;
  return typeof typeId === "string" ? typeId : null;
}

export function canReceiveNonRecordWebhookEvent(
  event: Pick<EventLog, "kind" | "payload">,
  access: RecordReaderAccess,
): boolean {
  const data = webhookEventData(event.kind);
  if (data === null) return false;
  if (data !== "records") return access.canReadSystem(data);
  const typeId = payloadTypeId(event.payload);
  return access.readsEveryList || (typeId !== null && access.readableTypeIds.has(typeId));
}

export function webhookOwnerPauseReason(
  events: readonly string[],
  access: RecordReaderAccess | null,
): WebhookOwnerPauseReason | null {
  if (!access) return WEBHOOK_PAUSE_REASON_OWNER_INACTIVE;
  const lost = events.some((event) => webhookEventData(event) !== null && !canSubscribeToWebhookEvent(event, access));
  return lost ? WEBHOOK_PAUSE_REASON_OWNER_ACCESS_LOST : null;
}

export type WebhookMemberAccessReader = {
  readerAccess(companyId: string, userId: string): Promise<RecordReaderAccess | null>;
};
