import { describe, expect, it, vi } from "vitest";

import { unverifiedPasswordSignInRefusal } from "../unverified-password-sign-in";

function signIn(
  credential: { passwordHash: string | null } | null,
  body: unknown = { email: "Ada@Example.com", password: "P" },
) {
  return {
    body,
    findUnverifiedCredential: vi.fn().mockResolvedValue(credential),
    verifyPassword: vi.fn().mockResolvedValue(true),
    hashPassword: vi.fn().mockResolvedValue("hash"),
  };
}

describe("password sign-in to an account whose address is not confirmed", () => {
  it("answers exactly like a wrong password, even when the password is right, after checking it the same way", async () => {
    const attempt = signIn({ passwordHash: "stored-hash" });

    const refusal = await unverifiedPasswordSignInRefusal(attempt);

    expect(refusal?.statusCode).toBe(401);
    expect(refusal?.body?.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(attempt.findUnverifiedCredential).toHaveBeenCalledWith("ada@example.com");
    expect(attempt.verifyPassword).toHaveBeenCalledWith("stored-hash", "P");
  });

  it("still spends a password hash when the unconfirmed account has no password", async () => {
    const attempt = signIn({ passwordHash: null });

    expect((await unverifiedPasswordSignInRefusal(attempt))?.body?.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(attempt.hashPassword).toHaveBeenCalledWith("P");
  });

  it("leaves confirmed and unknown addresses to the normal sign-in", async () => {
    const attempt = signIn(null);

    expect(await unverifiedPasswordSignInRefusal(attempt)).toBeNull();
    expect(attempt.verifyPassword).not.toHaveBeenCalled();
    expect(await unverifiedPasswordSignInRefusal(signIn(null, { email: 1 }))).toBeNull();
  });
});
