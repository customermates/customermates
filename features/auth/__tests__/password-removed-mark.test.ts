import { describe, expect, it } from "vitest";

import { sealSecret } from "@/core/security/secret-box";

import { isPasswordRemovedMarkOf, passwordRemovedCookie } from "../password-removed-mark";

const OWNER = "login-of-the-owner";

describe("the mark of a removed password", () => {
  it("counts only for the login whose password was removed", () => {
    const { value } = passwordRemovedCookie(OWNER);

    expect(isPasswordRemovedMarkOf(value, OWNER)).toBe(true);
    expect(isPasswordRemovedMarkOf(value, "another-login")).toBe(false);
    expect(isPasswordRemovedMarkOf(value, undefined)).toBe(false);
  });

  it("cannot be read or made in the browser", () => {
    const { value, options } = passwordRemovedCookie(OWNER);

    expect(value).not.toContain(OWNER);
    expect(options).toMatchObject({ httpOnly: true, maxAge: 900 });
    for (const forged of [undefined, "", OWNER, sealSecret(OWNER, ["another-purpose"])])
      expect(isPasswordRemovedMarkOf(forged, OWNER)).toBe(false);
  });
});
