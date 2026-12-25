import { describe, expect, it } from "vitest";

import { constantTimeEqual } from "../constant-time-equal";

describe("comparison in constant time", () => {
  it.each(["", "a", "Bearer 0123456789abcdef", "Schlüssel für Zürich"])("finds %j equal to itself", (value) => {
    expect(constantTimeEqual(value, String(value))).toBe(true);
  });

  it.each([
    ["another last character", "0123456789abcdef", "0123456789abcdee"],
    ["another length", "0123456789abcdef", "0123456789abcde"],
    ["nothing given", "", "0123456789abcdef"],
    ["nothing expected", "0123456789abcdef", ""],
    ["another case", "ABCDEF", "abcdef"],
    ["a space at the end", "abcdef ", "abcdef"],
    ["letters that take more than one byte, as many as expected", "é".repeat(64), "a".repeat(64)],
  ])("refuses %s", (_label, given, expected) => {
    expect(constantTimeEqual(given, expected)).toBe(false);
  });
});
