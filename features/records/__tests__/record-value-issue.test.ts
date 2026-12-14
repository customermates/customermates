import { describe, expect, it } from "vitest";

import type { RecordField, RecordScalar } from "../record-model.schema";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { failureUnwindCause } from "@/core/validation/failure-unwind";
import { recordValueIssue } from "../record-model-validation";
import { recordFieldErrors, recordValuesErrorTree } from "../record-mutation-failure";
import { normalizeRecordScalar } from "../record-value-normalization";

function field(valueType: RecordField["valueType"], overrides: Partial<RecordField> = {}): RecordField {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    typeId: "00000000-0000-4000-8000-000000000002",
    key: "value",
    label: "Value",
    description: null,
    valueType,
    multiple: false,
    required: false,
    archived: false,
    publishedSummary: false,
    behavior: { kind: "input" },
    options: [],
    position: 0,
    ...overrides,
  } as RecordField;
}

const text = (value: string): RecordScalar => ({ kind: "text", value });

function unwound(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return failureUnwindCause(error);
  }
  throw new Error("Expected a failure");
}

describe("record value validation", () => {
  it.each([["url", "not a url", CustomErrorCode.invalidUrl]] as const)(
    "names the specific %s failure",
    (valueType, value, code) => {
      expect(recordValueIssue(text(value), field(valueType))).toBe(code);
    },
  );

  it("names number, date, range and option failures", () => {
    expect(recordValueIssue({ kind: "decimal", value: "1e400", currency: null }, field("number"))).toBe(
      CustomErrorCode.recordNumberInvalid,
    );
    expect(recordValueIssue(text("2026-01-01"), field("date"))).toBe(CustomErrorCode.recordDateInvalid);
    expect(recordValueIssue({ kind: "range", start: "2026-02-01", end: "2026-01-01" }, field("dateRange"))).toBe(
      CustomErrorCode.recordDateRangeInvalid,
    );
    expect(recordValueIssue({ kind: "select", value: "missing" }, field("select"))).toBe(
      CustomErrorCode.recordOptionInvalid,
    );
    expect(recordValueIssue({ kind: "boolean", value: true }, field("member"))).toBe(
      CustomErrorCode.recordValueTypeMismatch,
    );
  });

  it("fails a write with the field path and a specific code", () => {
    const path = ["mutation", "fields", 2, "value"];
    expect(unwound(() => normalizeRecordScalar(text("not a url"), field("url"), path))).toMatchObject({
      code: CustomErrorCode.invalidUrl,
      path,
    });
    expect(unwound(() => normalizeRecordScalar(null, field("text", { required: true }), path))).toMatchObject({
      code: CustomErrorCode.recordValueRequired,
      path,
      values: { field: "Value" },
    });
  });

  it.each([["2026-11-30T23:30:00-08:00"], ["2026-11-30T23:30:00Z"], ["2026-11-30T00:00:00+02:00"]])(
    "refuses the timestamp %s for a date-only field instead of storing another day",
    (value) => {
      const path = ["mutation", "fields", 0, "value"];
      expect(unwound(() => normalizeRecordScalar({ kind: "date", value }, field("date"), path))).toMatchObject({
        code: CustomErrorCode.recordDateInvalid,
        path,
      });
    },
  );

  it.each([
    ["2026-11-30", "2026-11-30"],
    ["2026-11-30T00:00:00Z", "2026-11-30"],
    ["2026-11-30T00:00:00.000Z", "2026-11-30"],
  ])("stores %s in a date-only field as the calendar day %s", (value, day) => {
    expect(normalizeRecordScalar({ kind: "date", value }, field("date"))).toEqual({ kind: "date", value: day });
  });

  it("maps mutation failures to the fields that were sent", () => {
    const errors = recordFieldErrors(
      {
        kind: "validation",
        issues: [
          { code: "custom", path: ["mutation", "fields", 1, "value"], message: "Enter a valid email address." },
          { code: "custom", path: ["mutation", "fields"], message: "Name needs a value." },
        ],
      },
      ["first", "second"],
    );
    expect(errors).toEqual({ errors: ["Name needs a value."], fields: { second: ["Enter a valid email address."] } });
    expect(recordValuesErrorTree(errors)).toEqual({
      errors: ["Name needs a value."],
      properties: { values: { errors: [], properties: { second: { errors: ["Enter a valid email address."] } } } },
    });
  });

  it("marks the refused part of an address as well as the address field", () => {
    const message = "In Address, 6825 is not a postal code of the chosen country. Postal codes there look like 26133.";
    const errors = recordFieldErrors(
      {
        kind: "validation",
        issues: [{ code: "custom", path: ["mutation", "fields", 0, "value", "postalCode"], message }],
      },
      ["address"],
    );
    expect(errors).toEqual({
      errors: [],
      fields: { address: [message] },
      parts: { address: { postalCode: [message] } },
    });
    expect(recordValuesErrorTree(errors)).toEqual({
      errors: [],
      properties: {
        values: {
          errors: [],
          properties: { address: { errors: [message], properties: { postalCode: { errors: [message] } } } },
        },
      },
    });
  });

  it("maps a refused assignee to the Assigned to field", () => {
    const message = "This member is inactive or not part of this workspace. Choose an active member.";
    const errors = recordFieldErrors(
      { kind: "validation", issues: [{ code: "custom", path: ["mutation", "assignedUserIds"], message }] },
      ["first"],
    );
    expect(errors).toEqual({ errors: [], fields: {}, assignees: [message] });
    expect(recordValuesErrorTree(errors)).toEqual({
      errors: [],
      properties: { values: { errors: [], properties: {} }, assignedUserIds: { errors: [message] } },
    });
  });
});
