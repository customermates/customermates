import { describe, expect, it } from "vitest";

import { sealSecret } from "@/core/security/secret-box";

import { decodePendingSignup, encodePendingSignup } from "../pending-signup-codec";

const signup = { email: "new@example.com", authUserId: "signed-up-user", callbackURL: "/auth/invitation" };

describe("the remembered sign-up", () => {
  it("keeps the address, the login and the way back together", () => {
    expect(decodePendingSignup(encodePendingSignup(signup))).toEqual(signup);
  });

  it("cannot be read in the browser that keeps it", () => {
    const value = encodePendingSignup(signup);
    const parts = value.split(".").map((part) => Buffer.from(part, "base64url").toString("utf8"));

    for (const fact of Object.values(signup)) expect([value, ...parts].join(" ")).not.toContain(fact);
    expect(encodePendingSignup(signup)).not.toBe(value);
    expect(encodePendingSignup({ ...signup, authUserId: "other-new-user" })).toHaveLength(value.length);
  });

  it("counts a value that cannot be opened as no sign-up", () => {
    const [version, iv, tag, data = ""] = encodePendingSignup(signup).split(".");
    const changed = `${data.startsWith("A") ? "B" : "A"}${data.slice(1)}`;

    for (const value of [
      "not-a-signup",
      signup.email,
      `${version}.${iv}.${tag}`,
      `${version}.${iv}.${tag}.${changed}`,
      sealSecret(JSON.stringify(signup), ["another-purpose"]),
      sealSecret("not-a-signup", ["pending-signup"]),
    ])
      expect(decodePendingSignup(value), value).toBeNull();
  });
});
