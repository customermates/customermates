import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CAMPAIGN = [
  ["utm_source", "google"],
  ["utm_campaign", "dach-claude"],
];

let root: Root;

async function freshVisit(address: string, referrer = "") {
  vi.resetModules();
  window.history.replaceState({}, "", address);
  vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);
  return import("../visit-campaign");
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("the campaign of a visit", () => {
  it("comes from the address and stays when a later page does not name it", async () => {
    const { rememberVisitCampaign } = await freshVisit("/de/lp/preise?utm_source=google&utm_campaign=dach-claude");

    expect(rememberVisitCampaign()).toEqual(CAMPAIGN);
    window.history.replaceState({}, "", "/de/pricing");
    expect(rememberVisitCampaign()).toEqual(CAMPAIGN);
  });

  it("comes from our own page before when a link of it opens in a new tab", async () => {
    const ownPage = `${window.location.origin}/de/lp/preise?utm_source=google&utm_campaign=dach-claude&gclid=Cj0Test`;
    const { rememberVisitCampaign } = await freshVisit("/de/pricing", ownPage);

    expect(rememberVisitCampaign()).toEqual(CAMPAIGN);
  });

  it("is never taken from another website", async () => {
    const { rememberVisitCampaign } = await freshVisit("/de/pricing", "https://example.com/?utm_source=google");

    expect(rememberVisitCampaign()).toEqual([]);
  });

  it("goes along between the sign-up and the sign-in page", async () => {
    const { usePathWithVisitCampaign } = await freshVisit("/de/auth/signup?utm_source=google&gclid=Cj0Test");
    function SignInPath() {
      return usePathWithVisitCampaign("/auth/signin?invite=abc");
    }

    act(() => root.render(createElement(SignInPath)));

    expect(document.body.textContent).toBe("/auth/signin?invite=abc&utm_source=google");
  });

  it("goes along with a path that changes, which is never followed by the path before it", async () => {
    const { usePathWithVisitCampaign } = await freshVisit("/de/auth/signin?utm_source=google");
    const rendered: string[] = [];
    function SignUpPath({ path }: { path: string }) {
      rendered.push(usePathWithVisitCampaign(path));
      return null;
    }
    act(() => root.render(createElement(SignUpPath, { path: "/auth/signup" })));
    rendered.length = 0;

    act(() => root.render(createElement(SignUpPath, { path: "/auth/signup?intent=abc" })));

    expect(rendered).toEqual(["/auth/signup?intent=abc&utm_source=google"]);
  });
});
