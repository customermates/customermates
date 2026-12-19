import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { zx } from "@/core/validation/validation.utils";
import { CustomErrorCode } from "@/core/validation/validation.types";
import {
  RecordTriggerDefinitionSchema,
  RecordTriggerSourceSchema,
} from "@/features/records/record-event-subscription.schema";
import { WEBHOOK_EVENTS } from "./webhook-event-registry";
import {
  WEBHOOK_PAUSE_REASON_OWNER_ACCESS_LOST,
  WEBHOOK_PAUSE_REASON_OWNER_INACTIVE,
  WEBHOOK_PAUSE_REASON_TRIGGER_FIELD_DELETED,
} from "./webhook-pause-reason";

export const WebhookEventSchema = z.enum(WEBHOOK_EVENTS);

export const WEBHOOK_MASKED_VALUE = "********";

export const WEBHOOK_URL_MAX_CHARS = 2048;

export function isWebhookEndpointUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname) && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

export const WebhookEndpointSchema = zx
  .secureUrl()
  .superRefine((value, ctx) => {
    if (!z.url({ protocol: /^(https?|mailto|tel)$/ }).safeParse(value).success) return;
    if (value.length > WEBHOOK_URL_MAX_CHARS) {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.webhookUrlTooLong, maximum: WEBHOOK_URL_MAX_CHARS },
      });
    }
    if (!isWebhookEndpointUrl(value))
      ctx.addIssue({ code: "custom", params: { error: CustomErrorCode.webhookEndpointInvalid } });
  })
  .meta({ maxLength: WEBHOOK_URL_MAX_CHARS })
  .describe("HTTP or HTTPS endpoint with a valid host and no username or password");

export const WEBHOOK_OWNER_PAUSE_REASONS = [
  WEBHOOK_PAUSE_REASON_OWNER_INACTIVE,
  WEBHOOK_PAUSE_REASON_OWNER_ACCESS_LOST,
] as const;
export type WebhookOwnerPauseReason = (typeof WEBHOOK_OWNER_PAUSE_REASONS)[number];

const WEBHOOK_PAUSE_REASONS = [WEBHOOK_PAUSE_REASON_TRIGGER_FIELD_DELETED, ...WEBHOOK_OWNER_PAUSE_REASONS] as const;

export function isWebhookOwnerPauseReason(reason: string | null | undefined): reason is WebhookOwnerPauseReason {
  return (WEBHOOK_OWNER_PAUSE_REASONS as readonly string[]).includes(reason ?? "");
}

export const WebhookDtoSchema = z.object({
  id: z.uuid(),
  url: zx.secureUrl(),
  description: z.string().nullable(),
  events: z.array(WebhookEventSchema),
  secret: z.string().nullable(),
  headers: z.record(z.string(), z.string()).nullable(),
  bodyTemplate: z.string().nullable(),
  enabled: z.boolean(),
  pausedReason: z
    .enum(WEBHOOK_PAUSE_REASONS)
    .nullable()
    .optional()
    .describe(
      "Why the webhook was paused automatically: triggerFieldDeleted (its only trigger field was deleted), ownerInactive (its owner is no longer an active member) or ownerAccessLost (its owner can no longer read one of its events). Turning it back on makes the member who does so its owner.",
    ),
  recordTrigger: RecordTriggerDefinitionSchema.nullable().optional(),
  recordSources: z.array(RecordTriggerSourceSchema).nullable().optional(),
  recordOwnerUserId: z.uuid().nullable().optional(),
  ownerUserId: z
    .uuid()
    .nullable()
    .optional()
    .describe(
      "The member who owns the webhook, by default its creator. Every delivery follows this member's current access.",
    ),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type WebhookDto = Data<typeof WebhookDtoSchema>;

export const WebhookPublicDtoSchema = WebhookDtoSchema.omit({
  secret: true,
  headers: true,
}).extend({
  hasSecret: z.boolean(),
  headerNames: z.array(z.string()),
});
