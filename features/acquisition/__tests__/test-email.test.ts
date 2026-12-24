import { describe, expect, it } from "vitest";

import { SUPPORT_EMAIL } from "@/core/config/brand";

import { isTestEmail } from "../test-email";

describe("test accounts", () => {
  it.each([
    SUPPORT_EMAIL,
    "jane@example.com",
    "jane@EXAMPLE.org",
    "jane@mailinator.com",
    "jane@studio.test",
    "jane@studio.example",
    "test@acme.de",
    "jane+test2@acme.de",
    "e2e.signup@acme.de",
    "qa-7@acme.de",
  ])("recognizes %s", (email) => {
    expect(isTestEmail(email)).toBe(true);
  });

  it.each(["jane@acme.de", "contest@acme.de", "jane@testing-lab.de", "checkout@acme.de", "demokratie@acme.de"])(
    "leaves %s alone",
    (email) => {
      expect(isTestEmail(email)).toBe(false);
    },
  );
});
