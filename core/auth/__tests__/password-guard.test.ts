import { describe, expect, it, vi } from "vitest";

import { PASSWORD_GUESSABLE_CODE, PASSWORD_INVALID_CODE, weakPasswordRefusal } from "../password-guard";

function source(path: string, body: unknown, emails: { reset?: string | null; session?: string | null } = {}) {
  return {
    path,
    body,
    emailForResetToken: vi.fn().mockResolvedValue(emails.reset ?? null),
    sessionEmail: vi.fn().mockResolvedValue(emails.session ?? null),
  };
}

describe("passwords set through the auth API directly", () => {
  it.each([
    ["/sign-up/email", { email: "new@example.com", password: "        ", name: "x" }],
    ["/sign-up/email", { email: "new@example.com", password: "aaaaaaaa", name: "x" }],
    ["/reset-password", { token: "t", newPassword: "aaaaaaaa" }],
    ["/change-password", { currentPassword: "Old-Pass1!", newPassword: "aaaaaaaa" }],
  ])("refuses a password the forms would refuse on %s", async (path, body) => {
    const refusal = await weakPasswordRefusal(source(path, body));
    expect(refusal?.body?.code).toBe(PASSWORD_INVALID_CODE);
    expect(refusal?.statusCode).toBe(400);
  });

  it("refuses the address itself as the password at sign-up", async () => {
    const refusal = await weakPasswordRefusal(
      source("/sign-up/email", { email: "Mia.Berger@example.com", password: "Mia.Berger@example.com1" }),
    );
    expect(refusal?.body?.code).toBe(PASSWORD_GUESSABLE_CODE);
  });

  it("checks a reset against the address of the account the token belongs to", async () => {
    const reset = source(
      "/reset-password",
      { token: "abc", newPassword: "Mia.Berger#2026" },
      { reset: "mia.berger@example.com" },
    );
    expect((await weakPasswordRefusal(reset))?.body?.code).toBe(PASSWORD_GUESSABLE_CODE);
    expect(reset.emailForResetToken).toHaveBeenCalledWith("abc");
  });

  it("checks a change against the signed-in account's address", async () => {
    const change = source(
      "/change-password",
      { currentPassword: "x", newPassword: "Mia.Berger#2026" },
      { session: "mia.berger@example.com" },
    );
    expect((await weakPasswordRefusal(change))?.body?.code).toBe(PASSWORD_GUESSABLE_CODE);
  });

  it("lets a strong password through and leaves other endpoints alone", async () => {
    expect(
      await weakPasswordRefusal(source("/sign-up/email", { email: "a@b.de", password: "CorrectHorse123!" })),
    ).toBeNull();
    expect(await weakPasswordRefusal(source("/sign-in/email", { email: "a@b.de", password: "aaaaaaaa" }))).toBeNull();
  });
});
