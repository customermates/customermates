import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ push: vi.fn(), track: vi.fn() }));

vi.mock("@vercel/analytics", () => ({ track: mocks.track }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));

import { CampaignLinkCarrier } from "../campaign-link-carrier";
import { SIGNUP_LINK_EVENT } from "../signup-link-analytics";

let container: HTMLDivElement;
let root: Root;
const stayOnPage = (event: Event) => event.preventDefault();

function link(href: string): HTMLAnchorElement {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.textContent = "link";
  document.body.append(anchor);
  return anchor;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/de/lp/statt-excel?utm_source=google&utm_medium=cpc&gclid=Cj0Test");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.render(createElement(CampaignLinkCarrier)));
  document.addEventListener("click", stayOnPage);
});

afterEach(() => {
  document.removeEventListener("click", stayOnPage);
  act(() => root.unmount());
  document.body.replaceChildren();
  window.history.replaceState({}, "", "/");
});

describe("campaign of the visit", () => {
  it("reaches the sign-up from a second page whose address no longer names it", () => {
    window.history.pushState({}, "", "/de/pricing");
    const anchor = link("/de/auth/signup?job=followup");

    anchor.click();

    expect(mocks.push).toHaveBeenCalledExactlyOnceWith(
      "/auth/signup?job=followup&utm_source=google&utm_medium=cpc&from=%2Fde%2Fpricing",
      { locale: "de" },
    );
  });

  it("reaches the sign-in page, from which the visitor can still sign up", () => {
    window.history.pushState({}, "", "/de/pricing");
    const anchor = link("/de/auth/signin");

    anchor.click();

    expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/auth/signin?utm_source=google&utm_medium=cpc", {
      locale: "de",
    });
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it("is replaced by the campaign of a newer address", () => {
    window.history.pushState({}, "", "/de/pricing?utm_source=newsletter");
    const anchor = link("/de/auth/signup");

    anchor.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2 }));

    expect(new URL(anchor.href).search).toBe("?utm_source=newsletter&from=%2Fde%2Fpricing");
  });

  it("stays off links to other pages", () => {
    const pricing = link("/de/pricing");

    pricing.click();

    expect(new URL(pricing.href).search).toBe("");
    expect(mocks.push).not.toHaveBeenCalled();
  });
});

describe("sign-up link event", () => {
  it("counts a click on a sign-up link once, with the content page path and the goal but no click id", () => {
    const anchor = link("/de/auth/signup?job=workspace");

    anchor.click();

    expect(mocks.track).toHaveBeenCalledTimes(1);
    expect(mocks.track).toHaveBeenCalledWith(SIGNUP_LINK_EVENT, { page: "/de/lp/statt-excel", job: "workspace" });
    expect(JSON.stringify(mocks.track.mock.calls)).not.toContain("Cj0Test");
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it("counts a middle click that opens the sign-up in a new tab", () => {
    const anchor = link("/de/auth/signup?job=agent");

    anchor.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 }));

    expect(mocks.track).toHaveBeenCalledWith(SIGNUP_LINK_EVENT, { page: "/de/lp/statt-excel", job: "agent" });
  });

  it("counts the button that leads agents in as a way to the sign-up, and leaves its link as it is", () => {
    window.history.pushState({}, "", "/de");
    const anchor = link("/de/connect-agent");

    anchor.click();

    expect(mocks.track).toHaveBeenCalledExactlyOnceWith(SIGNUP_LINK_EVENT, { page: "/de", job: "agent" });
    expect(new URL(anchor.href).pathname + new URL(anchor.href).search).toBe("/de/connect-agent");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("does not count other links, the context menu or Enter (Enter fires its own click)", () => {
    const signup = link("/de/auth/signup?job=workspace");
    const pricing = link("/de/pricing");

    pricing.click();
    signup.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2 }));
    signup.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));

    expect(mocks.track).not.toHaveBeenCalled();
  });
});
