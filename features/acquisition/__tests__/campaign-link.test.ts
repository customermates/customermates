import { describe, expect, it } from "vitest";

import {
  campaignParams,
  isSameSiteAgentLink,
  isSameSiteCampaignLink,
  isSameSiteSignupLink,
  pathWithCampaign,
  signupLinkFromPage,
  withCampaignParams,
} from "../campaign-link";

const PAGE =
  "https://customermates.com/de/lp/crm-system?utm_source=google&utm_medium=cpc&utm_campaign=test&utm_content=test&utm_term=test&gclid=x";

describe("campaign links", () => {
  it("reads the five utm parameters and nothing else", () => {
    expect(campaignParams(new URL(PAGE).search)).toEqual([
      ["utm_source", "google"],
      ["utm_medium", "cpc"],
      ["utm_campaign", "test"],
      ["utm_content", "test"],
      ["utm_term", "test"],
    ]);
  });

  it("drops values the signup would reject", () => {
    expect(campaignParams("?utm_source=google&utm_term=%3Cscript%3E&utm_Medium=cpc&utm_id=1")).toEqual([
      ["utm_source", "google"],
    ]);
  });

  it("adds the label to this site's signup link and keeps its own parameters", () => {
    const out = new URL(withCampaignParams("/de/auth/signup?job=workspace", PAGE));
    expect(out.pathname).toBe("/de/auth/signup");
    expect(out.searchParams.get("job")).toBe("workspace");
    expect(out.searchParams.get("utm_term")).toBe("test");
    expect(out.searchParams.get("gclid")).toBeNull();
  });

  it("adds the label to the public demo", () => {
    const out = new URL(withCampaignParams("https://demo.customermates.com/de/w/kleine-unternehmen/dashboard", PAGE));
    expect(out.host).toBe("demo.customermates.com");
    expect(out.searchParams.get("utm_source")).toBe("google");
  });

  it("lets the demo's signup button carry the label back to the cloud signup", () => {
    const demoPage =
      "https://demo.customermates.com/de/w/kleine-unternehmen/inbox?utm_source=google&utm_term=crm%20system";
    const out = new URL(
      withCampaignParams("https://customermates.com/de/auth/signup?job=workspace", demoPage, {
        signupOrigins: ["https://customermates.com"],
      }),
    );
    expect(out.searchParams.get("utm_term")).toBe("crm system");
    expect(out.searchParams.get("job")).toBe("workspace");
  });

  it("leaves other links and pages without a label alone", () => {
    expect(withCampaignParams("/de/pricing", PAGE)).toBe("/de/pricing");
    expect(withCampaignParams("https://example.com/auth/signup", PAGE)).toBe("https://example.com/auth/signup");
    expect(withCampaignParams("/de/auth/signup", "https://customermates.com/de/lp/preise")).toBe("/de/auth/signup");
  });

  it("does not overwrite a campaign the link names itself", () => {
    const out = new URL(withCampaignParams("/de/auth/signup?utm_source=newsletter", PAGE));
    expect(out.searchParams.get("utm_source")).toBe("newsletter");
    expect(out.searchParams.get("utm_medium")).toBe("cpc");
  });
});

describe("signup links from a marketing page", () => {
  it("carry the five utm values and the landing path, never the click id", () => {
    const out = new URL(signupLinkFromPage("/de/auth/signup", PAGE));

    expect(out.pathname).toBe("/de/auth/signup");
    expect(out.searchParams.get("utm_source")).toBe("google");
    expect(out.searchParams.get("utm_campaign")).toBe("test");
    expect(out.searchParams.get("from")).toBe("/de/lp/crm-system");
    expect(out.searchParams.get("gclid")).toBeNull();
  });

  it("carry the landing path even when the page has no campaign", () => {
    const out = new URL(signupLinkFromPage("/en/auth/signup", "https://customermates.com/en/features/simple-crm"));

    expect(out.searchParams.get("from")).toBe("/en/features/simple-crm");
    expect([...out.searchParams.keys()]).toEqual(["from"]);
  });

  it("keep a landing path the link already names and leave other links alone", () => {
    expect(new URL(signupLinkFromPage("/de/auth/signup?from=/de/preise", PAGE)).searchParams.get("from")).toBe(
      "/de/preise",
    );
    expect(signupLinkFromPage("/de/pricing", PAGE)).toBe("/de/pricing");
    expect(signupLinkFromPage("https://example.com/auth/signup", PAGE)).toBe("https://example.com/auth/signup");
  });

  it("recognise only this site's signup links as client navigations", () => {
    expect(isSameSiteSignupLink("/de/auth/signup?utm_source=google", PAGE)).toBe(true);
    expect(isSameSiteSignupLink("https://demo.customermates.com/?utm_source=google", PAGE)).toBe(false);
    expect(isSameSiteSignupLink("/de/pricing", PAGE)).toBe(false);
    expect(isSameSiteSignupLink("/de/auth/signin", PAGE)).toBe(false);
  });

  it("recognise this site's page for agents with and without a language", () => {
    expect(isSameSiteAgentLink("/de/connect-agent", PAGE)).toBe(true);
    expect(isSameSiteAgentLink("/connect-agent", PAGE)).toBe(true);
    expect(isSameSiteAgentLink("/de/docs/connect-agent", PAGE)).toBe(false);
    expect(isSameSiteAgentLink("https://example.com/connect-agent", PAGE)).toBe(false);
    expect(isSameSiteAgentLink("/de/auth/signup?job=agent", PAGE)).toBe(false);
  });
});

describe("a visit that moves on from the page of the ad", () => {
  const secondPage = "https://customermates.com/de/pricing";
  const campaign = campaignParams(new URL(PAGE).search);

  it("keeps the campaign of the visit and names the page the signup was opened from", () => {
    const out = new URL(signupLinkFromPage("/de/auth/signup?job=followup", secondPage, { campaign }));

    expect(campaignParams(out.search)).toEqual(campaign);
    expect(out.searchParams.get("from")).toBe("/de/pricing");
    expect(out.searchParams.get("job")).toBe("followup");
    expect(out.searchParams.get("gclid")).toBeNull();
  });

  it("carries the campaign to the sign-in page, whose signup link has no address of its own", () => {
    const out = new URL(signupLinkFromPage("/de/auth/signin", PAGE));

    expect(campaignParams(out.search)).toEqual(campaign);
    expect(out.searchParams.get("from")).toBeNull();
    expect(isSameSiteCampaignLink(out.toString(), PAGE)).toBe(true);
  });

  it("leaves a sign-in link without a campaign to its own navigation", () => {
    expect(signupLinkFromPage("/de/auth/signin", secondPage)).toBe("/de/auth/signin");
    expect(isSameSiteCampaignLink("/de/auth/signin", secondPage)).toBe(false);
    expect(isSameSiteCampaignLink("/de/auth/signup", secondPage)).toBe(true);
    expect(isSameSiteCampaignLink("https://example.com/auth/signin?utm_source=google", secondPage)).toBe(false);
  });

  it("puts the campaign on the same page in another language and keeps what the path already has", () => {
    expect(pathWithCampaign("/en/lp?gclid=x&cm_ads_pending=1#faq", [["utm_source", "google"]])).toBe(
      "/en/lp?gclid=x&cm_ads_pending=1&utm_source=google#faq",
    );
    expect(pathWithCampaign("/en/pricing?utm_source=newsletter", [["utm_source", "google"]])).toBe(
      "/en/pricing?utm_source=newsletter",
    );
    expect(pathWithCampaign("/en/pricing", [])).toBe("/en/pricing");
  });
});
