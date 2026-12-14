import { describe, expect, it } from "vitest";

import { passwordProblem } from "../password-policy";
import { CustomErrorCode } from "../validation.types";
import { zx } from "../validation.utils";

describe("the password rule", () => {
  it.each(["        ", "aaaaaaaa", "abcdefgh", "ABCDEFG1!", "Abcdefg!", "Ab1!", `Aa1!${"x".repeat(125)}`])(
    "refuses %j as not long or varied enough",
    (password) => {
      expect(passwordProblem(password)).toBe("invalid");
    },
  );

  it.each(["Password1!", "P@ssw0rd2024!", "Welcome123!", "Qwerty12#", "!Letmein99", "Customermates1!", "Passwort1!"])(
    "refuses the common password %j",
    (password) => {
      expect(passwordProblem(password)).toBe("guessable");
    },
  );

  it("refuses a password made from the account's own address", () => {
    expect(passwordProblem("Mia.Berger@example.com1", "mia.berger@example.com")).toBe("guessable");
    expect(passwordProblem("MIA.berger#2026x", "mia.berger@example.com")).toBe("guessable");
  });

  it.each(["CorrectHorse123!", "ValidPass1!", "Tr4m-Orbit-Lake"])("accepts %j", (password) => {
    expect(passwordProblem(password, "mia.berger@example.com")).toBeNull();
  });

  it("gives forms a separate message for a guessable password", () => {
    const result = zx.password().safeParse("Password1!");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ params: { error: CustomErrorCode.passwordGuessable } });
    expect(zx.password().safeParse("short").error?.issues[0]).toMatchObject({
      params: { error: CustomErrorCode.passwordInvalid },
    });
  });
});
