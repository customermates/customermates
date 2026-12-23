import type { Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import { expect } from "@playwright/test";
import { presetId } from "../../features/records/crm-preset";
import { RecordModelSchema, type RecordRef } from "../../features/records/record-model.schema";
import { assertPublishedResponse } from "../helpers/openapi-validator";

export async function postOk(page: Page, path: string, data: unknown) {
  const response = await page.request.post(path, { data });
  expect(response.status(), await response.text()).toBe(200);
  const body = await response.json();
  if (path.startsWith("/api/v1/")) assertPublishedResponse(path.slice("/api".length), "post", 200, body);
  return body;
}

export async function readModel(database: Client, companyId: string) {
  const result = await database.query(
    'SELECT snapshot FROM "RecordSchemaRevision" WHERE "companyId"=$1 ORDER BY revision DESC LIMIT 1',
    [companyId],
  );
  return RecordModelSchema.parse(result.rows[0]?.snapshot);
}

/** Creates a record in a list of the preset, for example `createRecord(page, companyId, "deal", { name: "Renewal" })`. */
export async function createRecord(
  page: Page,
  companyId: string,
  list: string,
  texts: Record<string, string>,
  more: { links?: unknown[]; identities?: { provider: string; value: string }[] } = {},
): Promise<RecordRef> {
  const { revision } = await postOk(page, "/api/v1/model/read", {});
  const created = await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId: presetId(companyId, list),
      fields: Object.entries(texts).map(([field, value]) => ({
        fieldId: presetId(companyId, `${list}.${field}`),
        value: { kind: "text", value },
      })),
      ...more,
    },
  });
  return created.refs[0];
}
