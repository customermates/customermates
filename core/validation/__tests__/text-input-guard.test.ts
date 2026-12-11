import { describe, expect, it } from "vitest";

import { CustomErrorCode } from "../validation.types";
import { findMalformedText, malformedTextCode } from "../text-input-guard";

describe("malformedTextCode", () => {
  it("accepts ordinary text, emoji and other complete characters", () => {
    expect(malformedTextCode("Ada Lovelace")).toBeNull();
    expect(malformedTextCode("Grüße 👋 東京")).toBeNull();
    expect(malformedTextCode("")).toBeNull();
  });

  it("names a null character", () => {
    expect(malformedTextCode("a\u0000b")).toBe(CustomErrorCode.mustNotContainNullChars);
  });

  it.each([["a\udc00b"], ["a\ud83d"], ["\ud83d\ud83d"]])("names the incomplete character in %j", (value) => {
    expect(malformedTextCode(value)).toBe(CustomErrorCode.mustNotContainInvalidChars);
  });
});

describe("findMalformedText", () => {
  it("finds values and keys at their path in nested objects and arrays", () => {
    expect(
      findMalformedText({
        search: "a\u0000b",
        groupPage: { collapsed: ["ok", "x\udc00"], overrides: { "k\u0000": 1 } },
        fine: { deep: ["text", 3, true, null] },
      }),
    ).toEqual([
      { path: ["search"], code: CustomErrorCode.mustNotContainNullChars },
      { path: ["groupPage", "collapsed", 1], code: CustomErrorCode.mustNotContainInvalidChars },
      { path: ["groupPage", "overrides", "k\u0000"], code: CustomErrorCode.mustNotContainNullChars },
    ]);
  });

  it("finds a malformed top-level string", () => {
    expect(findMalformedText("a\u0000")).toEqual([{ path: [], code: CustomErrorCode.mustNotContainNullChars }]);
  });

  it("does not walk into dates, buffers or class instances", () => {
    expect(findMalformedText({ at: new Date(), bytes: new Uint8Array([0]), map: new Map([["a\u0000", 1]]) })).toEqual(
      [],
    );
  });

  it("stops at a repeated reference", () => {
    const value: Record<string, unknown> = { name: "ok" };
    value.self = value;

    expect(findMalformedText(value)).toEqual([]);
  });
});
