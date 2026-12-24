import { hasBrand } from "./error-brand";

const DEFERRED_WEBHOOK_BRAND = Symbol.for("customermates.deferredWebhook");

export class DeferredWebhookError extends Error {
  constructor(reason: string) {
    super(`Unipile webhook deferred for a later attempt: ${reason}`);
    this.name = "DeferredWebhookError";
    (this as Record<symbol, unknown>)[DEFERRED_WEBHOOK_BRAND] = true;
  }

  static [Symbol.hasInstance](value: unknown): value is DeferredWebhookError {
    return hasBrand(value, DEFERRED_WEBHOOK_BRAND);
  }
}
