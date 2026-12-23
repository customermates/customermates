import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { BETTER_AUTH_SECRET: "a-secret-of-this-test-server-only" } }));

import { magicLinkWithSignup, signupOfMagicLink } from "../magic-link-signup";

const LINK = "https://app.example/api/auth/magic-link/verify?token=abc&callbackURL=%2Fonboarding";
const EMAIL = "New.Visitor@example.com";
const signup = {
  signupLastPage: "/en/features/claude-crm",
  signupCampaign: JSON.stringify({
    source: "google",
    medium: "cpc",
    campaign: "en-claude",
    content: null,
    term: "crm for claude",
  }),
};

describe("sign-up facts of a requested sign-in link", () => {
  it("travel in the link and come back for the address it was sent to", () => {
    const link = magicLinkWithSignup(LINK, EMAIL, signup);

    expect(new URL(link).searchParams.get("token")).toBe("abc");
    expect(new URL(link).searchParams.get("callbackURL")).toBe("/onboarding");
    expect(signupOfMagicLink(link, EMAIL.toLowerCase())).toEqual(signup);
    expect(signupOfMagicLink(magicLinkWithSignup(LINK, EMAIL, { signupLastPage: "/en/pricing" }), EMAIL)).toEqual({
      signupLastPage: "/en/pricing",
    });
  });

  it("cannot be read by anyone who only passes the link on", () => {
    const link = decodeURIComponent(magicLinkWithSignup(LINK, EMAIL, signup));

    for (const fact of ["claude", "google", "cpc", "features", "source"]) expect(link).not.toContain(fact);
  });

  it("count only for the address the link was sent to and only unchanged", () => {
    const link = magicLinkWithSignup(LINK, EMAIL, signup);

    expect(signupOfMagicLink(link, "somebody.else@example.com")).toBeNull();
    expect(signupOfMagicLink(link.slice(0, -2), EMAIL)).toBeNull();
    for (const other of [undefined, "not a link", LINK, `${LINK}&signup=`, `${LINK}&signup=v2.a.b.c`])
      expect(signupOfMagicLink(other, EMAIL), String(other)).toBeNull();
  });

  it("leave the link as it is when there are none or they are malformed", () => {
    for (const malformed of [undefined, {}, { signupLastPage: "https://evil.example/" }, { signupCampaign: "{}" }])
      expect(magicLinkWithSignup(LINK, EMAIL, malformed)).toBe(LINK);
  });
});
