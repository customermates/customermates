import { describe, expect, it } from "vitest";

import { memberName, memberNameOrEmail } from "../member-name";

describe("memberName", () => {
  it("joins both halves of the name", () => {
    expect(memberName({ firstName: "Max", lastName: "Bergmann" })).toBe("Max Bergmann");
  });

  it("tolerates a missing half and a person without a name", () => {
    expect(memberName({ firstName: "Max", lastName: null })).toBe("Max");
    expect(memberName({ firstName: "", lastName: "Bergmann" })).toBe("Bergmann");
    expect(memberName({ firstName: "  ", lastName: "  " })).toBe("");
    expect(memberName({})).toBe("");
  });
});

describe("memberNameOrEmail", () => {
  it("falls back to the email rather than rendering blank", () => {
    const email = "max@example.com";
    expect(memberNameOrEmail({ firstName: "Max", lastName: "Bergmann", email })).toBe("Max Bergmann");
    expect(memberNameOrEmail({ firstName: null, lastName: null, email })).toBe(email);
    expect(memberNameOrEmail({ firstName: "  ", lastName: "  ", email })).toBe(email);
  });
});
