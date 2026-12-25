import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createCrmPreset, presetId } from "../crm-preset";
import { compileRecordMeasure } from "../record-measure";
import { RecordMeasureSchema } from "../record-measure.schema";

describe("time zone of a measure's filters", () => {
  const companyId = randomUUID();
  const userId = randomUUID();
  const model = createCrmPreset(companyId);
  const relation = model.relationships.find(
    ({ sourceTypeId, targetTypeId }) =>
      sourceTypeId === presetId(companyId, "deal") && targetTypeId === presetId(companyId, "organization"),
  );
  if (!relation) throw new Error("The CRM preset links deals to organizations");
  const lastWeek = {
    filters: [
      { fieldId: "system:createdAt", operator: "inLastDays", value: { kind: "decimal", value: "7", currency: null } },
    ],
  };
  const zonesOf = (source: object, groupFilter: object) =>
    compileRecordMeasure(
      companyId,
      RecordMeasureSchema.parse({
        source: { typeId: relation.sourceTypeId, timeZone: "Asia/Tokyo", ...source },
        aggregation: "count",
        valueFieldId: null,
        groupBy: {
          path: [{ relationId: relation.id, direction: "outgoing" }],
          fieldId: null,
          filter: groupFilter,
        },
      }),
      model,
      new Map(model.types.map((type) => [type.id, { userId, access: "all" as const }])),
    ).values.filter((value) => value === "Asia/Tokyo" || value === "UTC");

  it("counts the days of a source filter in the zone of the source", () => {
    const zones = zonesOf(lastWeek, {});
    expect(zones).toContain("Asia/Tokyo");
    expect(zones).not.toContain("UTC");
  });

  it("counts the days of a group filter in the zone of the source", () => {
    const zones = zonesOf({}, lastWeek);
    expect(zones).toContain("Asia/Tokyo");
    expect(zones).not.toContain("UTC");
  });
});
