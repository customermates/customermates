import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { IncomingWebhookRepo } from "./incoming-webhook.repo";
import type { IncomingWebhookDeliveries } from "./incoming-webhook.schema";

import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { toIncomingDeliveryDto } from "./incoming-webhook-dto";
import { findManagedIncomingWebhook } from "./managed-incoming-webhook";

export async function readIncomingWebhookDeliveries(
  repo: Pick<IncomingWebhookRepo, "findWebhook" | "listDeliveries">,
  policy: Pick<RecordAccessPolicy, "load">,
  id: string,
  limit: number,
): Validated<IncomingWebhookDeliveries> {
  if (!(await findManagedIncomingWebhook(repo, policy, id, true)))
    return failNotFound(CustomErrorCode.incomingWebhookNotFound, ["id"]);
  const rows = await repo.listDeliveries(id, limit);
  return { ok: true as const, data: { deliveries: rows.map(toIncomingDeliveryDto) } };
}
