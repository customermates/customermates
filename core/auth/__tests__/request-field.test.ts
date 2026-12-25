import { describe, expect, it } from "vitest";

import { requestField } from "../request-field";

describe("requestField", () => {
  it("reads a text, also an empty one", () => {
    expect(requestField({ email: "ada@example.com" }, "email")).toBe("ada@example.com");
    expect(requestField({ email: "" }, "email")).toBe("");
  });

  it.each([undefined, null, "email", 7, [], {}, { email: 7 }, { email: null }, { email: ["ada@example.com"] }])(
    "answers null when there is no text: %j",
    (source) => {
      expect(requestField(source, "email")).toBeNull();
    },
  );
});
