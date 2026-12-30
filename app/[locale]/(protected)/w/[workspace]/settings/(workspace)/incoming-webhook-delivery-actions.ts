"use server";

import type { GetIncomingWebhookDeliveriesData } from "@/features/incoming-webhook/incoming-webhook.schema";

import { getGetIncomingWebhookDeliveriesInteractor } from "@/core/di";
import { serializeResult } from "@/core/utils/action-result";

export async function getIncomingWebhookDeliveriesAction(data: GetIncomingWebhookDeliveriesData) {
  return serializeResult(getGetIncomingWebhookDeliveriesInteractor().invoke(data));
}
