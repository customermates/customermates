import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordRepo } from "@/features/records/record.repo";
import type { IncomingWebhookFields } from "./incoming-webhook.schema";

import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { formFieldOptions } from "@/features/public-form/public-form-config-validation";

export async function readIncomingWebhookFields(
  records: Pick<RecordRepo, "getModel">,
  policy: Pick<RecordAccessPolicy, "load">,
  typeId: string,
): Validated<IncomingWebhookFields> {
  const [model, access] = await Promise.all([records.getModel(), policy.load()]);
  const type = model.types.find((entry) => entry.id === typeId && !entry.archived);
  if (!type || !access.actor || !access.canReadType(type.id))
    return failNotFound(CustomErrorCode.recordTypeNotFound, ["typeId"]);
  const fields = formFieldOptions(model, type.id).map(({ mustInclude: _mustInclude, ...field }) => field);
  return { ok: true as const, data: { typeLabel: type.label, fields } };
}
