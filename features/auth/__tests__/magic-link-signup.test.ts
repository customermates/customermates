import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted((): { BETTER_AUTH_SECRET: string; SECRET_BOX_KEY?: string } => ({
  BETTER_AUTH_SECRET: "a-secret-of-this-test-server-only",
}));

const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/env", () => ({ env }));
vi.mock("@/core/observability/server", () => ({ captureException }));

import { SecretBoxError } from "@/core/security/secret-box";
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

afterEach(() => {
  delete env.SECRET_BOX_KEY;
});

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

  it("never keep a sign-in link from being sent when the server cannot seal them, and the server says so", () => {
    const sealed = magicLinkWithSignup(LINK, EMAIL, signup);
    expect(captureException).not.toHaveBeenCalled();
    env.SECRET_BOX_KEY = "not 32 bytes";

    expect(magicLinkWithSignup(LINK, EMAIL, signup)).toBe(LINK);
    expect(captureException).toHaveBeenCalledExactlyOnceWith(expect.any(SecretBoxError), {
      level: "warning",
      tags: { kind: "magic-link-signup" },
    });
    expect(signupOfMagicLink(sealed, EMAIL)).toBeNull();
  });

  it("leave the link as it is when there are none or they are malformed", () => {
    for (const malformed of [undefined, {}, { signupLastPage: "https://evil.example/" }, { signupCampaign: "{}" }])
      expect(magicLinkWithSignup(LINK, EMAIL, malformed)).toBe(LINK);
  });
});
