import { describe, expect, it } from "vitest";

import { isJsonObject, jsonObject, jsonObjectOrEmpty } from "../json-object";

const NO_OBJECTS = [null, undefined, "", "text", 0, 7, true, false, [], [{ name: "Ada" }]];

describe("an object in JSON", () => {
  it("is what stands in curly brackets, also an empty one", () => {
    const person = { name: "Ada" };

    expect(isJsonObject(person)).toBe(true);
    expect(isJsonObject({})).toBe(true);
    expect(jsonObject(person)).toBe(person);
    expect(jsonObjectOrEmpty(person)).toBe(person);
  });

  it.each(NO_OBJECTS)("is not %j", (value) => {
    expect(isJsonObject(value)).toBe(false);
    expect(jsonObject(value)).toBeNull();
    expect(jsonObjectOrEmpty(value)).toEqual({});
  });
});
