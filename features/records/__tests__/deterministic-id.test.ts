import { describe, expect, it } from "vitest";

import { spreadsheetRecordId } from "@/features/data-transfer/spreadsheet/spreadsheet-conversion";

import { deterministicId } from "../deterministic-id";

const COMPANY_ID = "00000000-0000-4000-8000-000000000001";

describe("ids that follow from what they stand for", () => {
  it("stay the same for a workspace, so that a step taken twice finds what it made", () => {
    expect(deterministicId(COMPANY_ID, "field:organization:name")).toBe("70d5366e-f523-8150-88ea-25c7e5c47f14");
    expect(deterministicId(COMPANY_ID, "operation:1:record")).toBe("a6d62811-9aa8-85c2-8514-b0bb46591147");
  });

  it("stay the same for a row of an import, so that a file read twice makes no second record", () => {
    expect(spreadsheetRecordId("import-1", "record:2")).toBe("c8bc23a9-c78f-890f-8c90-37735bfb7f05");
    expect(spreadsheetRecordId("import-1", "identity:3:0")).toBe("9d83696c-e880-8835-87a7-91e3f9e178fc");
  });
});
