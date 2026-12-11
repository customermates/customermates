import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: () => {
    const t = (key: string) => key;
    return Promise.resolve(Object.assign(t, { raw: t }));
  },
}));

import type { RecordModel } from "../record-model.schema";

import { invalidConfigurationFailure } from "../configuration-issue-failure";

const FIELD_ID = "00000000-0000-4000-8000-0000000000f1";
const TYPE_ID = "00000000-0000-4000-8000-0000000000f2";

function model(required: boolean): RecordModel {
  return {
    fields: [{ id: FIELD_ID, typeId: TYPE_ID, label: "Stage", required }],
  } as unknown as RecordModel;
}

const putField = { operation: "putField", field: { id: FIELD_ID } };

describe("invalidConfigurationFailure", () => {
  it("names the field and the number of records without a value when a field becomes required", async () => {
    const result = await invalidConfigurationFailure(
      [{ code: "existing_values_incompatible", fieldId: FIELD_ID, typeId: TYPE_ID, count: 3, examples: [] }],
      model(true),
      [{ operation: "putType" }, putField],
    );

    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: ["operations", 1, "field", "required"],
        params: expect.objectContaining({
          error: "recordFieldRequiredMissingValues",
          field: "Stage",
          count: 3,
        }),
      }),
    ]);
  });

  it("keeps the general refusal when existing values cannot be converted", async () => {
    const result = await invalidConfigurationFailure(
      [{ code: "existing_values_incompatible", fieldId: FIELD_ID, typeId: TYPE_ID, count: 2, examples: ["abc"] }],
      model(false),
      [putField],
    );

    expect(result.error.issues[0]).toMatchObject({ path: [], params: { error: "recordConfigurationInvalid" } });
  });
});
