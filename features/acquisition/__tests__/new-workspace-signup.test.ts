import { describe, expect, it } from "vitest";

import { emailDomain, isBusinessEmail } from "../business-email";
import { campaignSummary, isCompanySignup, operatorSignupFields } from "../new-workspace-signup";

describe("business email", () => {
  it("treats free mail providers as private addresses", () => {
    expect(isBusinessEmail("jane@gmail.com")).toBe(false);
    expect(isBusinessEmail("jane@GMX.de")).toBe(false);
    expect(isBusinessEmail("jane@outlook.com")).toBe(false);
  });

  it("treats every other domain as a business address", () => {
    expect(isBusinessEmail("jane@acme.example")).toBe(true);
    expect(emailDomain("Jane@Acme.Example")).toBe("acme.example");
  });

  it("does not guess for a malformed address", () => {
    expect(isBusinessEmail("jane")).toBe(false);
    expect(isBusinessEmail("jane@")).toBe(false);
    expect(emailDomain("@acme.example")).toBeNull();
  });
});

describe("company signup", () => {
  it("needs a business address and a team above one person", () => {
    expect(isCompanySignup({ businessEmail: true, teamSize: "small" })).toBe(true);
    expect(isCompanySignup({ businessEmail: true, teamSize: "large" })).toBe(true);
    expect(isCompanySignup({ businessEmail: true, teamSize: "solo" })).toBe(false);
    expect(isCompanySignup({ businessEmail: true, teamSize: null })).toBe(false);
    expect(isCompanySignup({ businessEmail: false, teamSize: "medium" })).toBe(false);
  });

  it("names the campaign in the operator mail without its free words, which can name somebody", () => {
    expect(
      campaignSummary({ source: "google", medium: "cpc", campaign: "k1", content: "Jane Doe", term: "jane doe crm" }),
    ).toBe("source google, medium cpc, campaign k1");
    expect(
      campaignSummary({ source: null, medium: null, campaign: null, content: "Jane Doe", term: "jane doe crm" }),
    ).toBeNull();
    expect(campaignSummary(null)).toBeNull();
  });
});

describe("signup fields for the operator", () => {
  function lastPageShown(lastPage: string): string | undefined {
    return operatorSignupFields({ businessEmail: true, teamSize: null, campaign: null, template: null, lastPage }).find(
      ({ label }) => label === "Last page before signup",
    )?.value;
  }

  it.each(["/", "/de/features/simple-crm", "/en/blog/ai-crm", "/en/auth/signup?template=client-tracker", "/en/lp/crm"])(
    "names %s as the last page",
    (page) => {
      expect(lastPageShown(page)).toBe(page);
    },
  );

  it.each([
    "/en/w/jane-doe/dashboard",
    "/en/book/jane-doe",
    "/en/p/jane-doe",
    "/en/blog/jane@example.com",
    "/en/blog/jane%40example.com",
  ])("leaves out %s, whose address can name somebody", (page) => {
    expect(lastPageShown(page)).toBeUndefined();
  });
});
