import type { QueryRecordMeasureInteractor } from "@/features/records/query-record-measure.interactor";
import type { QueryRecordsInteractor } from "@/features/records/query-records.interactor";
import type { RecordRepo } from "@/features/records/record.repo";

import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/decorators/transaction-runner", () => ({ runInTransaction: (run: () => unknown) => run() }));
vi.mock("@/core/validation/interactor-failure-server", () => ({
  fail: (code: string, path: string[]) => ({ ok: false, code, path }),
}));

import { createCrmPreset } from "@/features/records/crm-preset";
import { CalendarWidgetQuerySchema } from "../record-calendar-widget.schema";
import { RecordCalendarWidgetReader } from "../record-calendar-widget-reader";

const model = createCrmPreset(randomUUID());
const type = model.types[0];
const dateField = {
  id: randomUUID(),
  typeId: type.id,
  label: "Due",
  valueType: "date" as const,
  behavior: { kind: "input" as const },
  required: false,
  archived: false,
  publishedSummary: false,
  options: [],
  position: 99,
};

describe("the calendar widget reader", () => {
  it.each([
    ["the zone of the calendar when the source names none", undefined, "Asia/Tokyo"],
    ["the zone of the source when it names one", "Europe/Berlin", "Europe/Berlin"],
  ])("counts the days of the filters in %s", async (_name, sourceZone, expected) => {
    const list = vi.fn().mockResolvedValue({ ok: true, data: { records: [], total: 0 } });
    const measure = vi.fn().mockResolvedValue({ ok: true, data: { groups: [], total: null } });
    const reader = new RecordCalendarWidgetReader(
      {
        getModel: () => Promise.resolve({ ...model, fields: [...model.fields, dateField] }),
      } as unknown as RecordRepo,
      { invoke: list } as unknown as QueryRecordsInteractor,
      { invoke: measure } as unknown as QueryRecordMeasureInteractor,
    );

    const result = await reader.preview(
      CalendarWidgetQuerySchema.parse({
        source: { typeId: type.id, ...(sourceZone ? { timeZone: sourceZone } : {}) },
        dateFieldId: dateField.id,
        layout: "month",
        timeZone: "Asia/Tokyo",
      }),
    );

    expect(result).toMatchObject({ ok: true });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ timeZone: expected }));
    expect(measure).toHaveBeenCalledWith(
      expect.objectContaining({ source: expect.objectContaining({ timeZone: expected }) }),
    );
  });
});
