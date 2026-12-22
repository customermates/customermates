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

  it("does not count other links, the context menu or Enter (Enter fires its own click)", () => {
    const signup = link("/de/auth/signup?job=workspace");
    const pricing = link("/de/pricing");

    pricing.click();
    signup.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2 }));
    signup.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));

    expect(mocks.track).not.toHaveBeenCalled();
  });
});
