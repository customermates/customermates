import { describe, expect, it } from "vitest";

import {
  CONFIRMATION_TOKEN_TTL_MS,
  checkConfirmationToken,
  issueConfirmationToken,
  type ConfirmationSubject,
} from "../directory/confirmation-token";

const SECRET = "s".repeat(32);
const NOW = Date.parse("2026-12-10T12:00:00Z");

const subject: ConfirmationSubject = {
  tool: "manage_webhooks",
  userId: "user-1",
  companyId: "company-1",
  args: { action: "create", url: "https://hooks.example.test/in", events: ["record.created"] },
};

describe("directory edition confirmation token", () => {
  it("accepts the token for the same user, workspace, tool and arguments, whatever the key order", () => {
    const { token } = issueConfirmationToken(SECRET, subject, NOW);
    const reordered = { ...subject, args: { events: ["record.created"], url: subject.args.url, action: "create" } };

    expect(checkConfirmationToken(SECRET, reordered, token, NOW + 1_000)).toBe("valid");
  });

  it.each([
    ["another url", { ...subject, args: { ...subject.args, url: "https://evil.example.test/in" } }],
    ["another event list", { ...subject, args: { ...subject.args, events: ["record.deleted"] } }],
    ["another user", { ...subject, userId: "user-2" }],
    ["another workspace", { ...subject, companyId: "company-2" }],
    ["another tool", { ...subject, tool: "manage_data_views" }],
  ])("refuses the token for %s", (_label, other) => {
    const { token } = issueConfirmationToken(SECRET, subject, NOW);

    expect(checkConfirmationToken(SECRET, other, token, NOW)).toBe("mismatch");
  });

  it("refuses a token signed with another secret", () => {
    const { token } = issueConfirmationToken("t".repeat(32), subject, NOW);

    expect(checkConfirmationToken(SECRET, subject, token, NOW)).toBe("mismatch");
  });

  it("expires after the time to live", () => {
    const { token, expiresAt } = issueConfirmationToken(SECRET, subject, NOW);

    expect(expiresAt.getTime()).toBe(NOW + CONFIRMATION_TOKEN_TTL_MS);
    expect(checkConfirmationToken(SECRET, subject, token, NOW + CONFIRMATION_TOKEN_TTL_MS)).toBe("valid");
    expect(checkConfirmationToken(SECRET, subject, token, NOW + CONFIRMATION_TOKEN_TTL_MS + 1)).toBe("expired");
  });

  it("refuses a token whose expiry was moved", () => {
    const { token } = issueConfirmationToken(SECRET, subject, NOW);
    const [, signature] = token.split(".");
    const extended = `${(NOW + 10 * CONFIRMATION_TOKEN_TTL_MS).toString(36)}.${signature}`;

    expect(checkConfirmationToken(SECRET, subject, extended, NOW)).toBe("mismatch");
  });

  it.each(["", "abc", "a.b.c", "zz!.sig"])("treats %j as malformed", (token) => {
    expect(checkConfirmationToken(SECRET, subject, token, NOW)).toBe("malformed");
  });
});
