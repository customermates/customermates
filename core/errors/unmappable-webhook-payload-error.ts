import { hasBrand } from "./error-brand";

const UNMAPPABLE_WEBHOOK_PAYLOAD_BRAND = Symbol.for("customermates.unmappableWebhookPayload");

export class UnmappableWebhookPayloadError extends Error {
  constructor(public readonly unipileMessageId: string | null) {
    super(
      `Unipile webhook payload could not be mapped to an ingestable item${unipileMessageId ? ` (${unipileMessageId})` : ""}`,
    );
    this.name = "UnmappableWebhookPayloadError";
    (this as Record<symbol, unknown>)[UNMAPPABLE_WEBHOOK_PAYLOAD_BRAND] = true;
  }

  static [Symbol.hasInstance](value: unknown): value is UnmappableWebhookPayloadError {
    return hasBrand(value, UNMAPPABLE_WEBHOOK_PAYLOAD_BRAND);
  }
}
