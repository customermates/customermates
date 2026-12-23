import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/navigation-guard.context", () => ({ useNavigationGuard: () => null }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/features/claude-crm" }));

import { LocaleMenu } from "../locale-menu";

const CAMPAIGN = "utm_source=google&utm_medium=cpc&utm_campaign=dach-claude";

let container: HTMLDivElement;
let root: Root;
const stayOnPage = (event: Event) => event.preventDefault();

function english(): HTMLAnchorElement {
  const anchor = container.querySelector<HTMLAnchorElement>('a[hreflang="en"]');
  if (!anchor) throw new Error("the language menu offers no English link");
  return anchor;
}

function openInNewTab(anchor: HTMLAnchorElement): URL {
  act(() => {
    anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
  });
  return new URL(anchor.href);
}

beforeEach(() => {
  window.history.replaceState({}, "", `/de/features/claude-crm?${CAMPAIGN}&gclid=Cj0Test`);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.render(createElement(LocaleMenu, { appMode: "cloud" })));
  document.addEventListener("click", stayOnPage);
});

afterEach(() => {
  document.removeEventListener("click", stayOnPage);
  act(() => root.unmount());
  document.body.replaceChildren();
  window.history.replaceState({}, "", "/");
});

describe("LocaleMenu on an ad visit", () => {
  it("takes the campaign and the undecided click to the page in the other language", () => {
    const target = openInNewTab(english());

    expect(target.pathname).toBe("/en/features/claude-crm");
    expect(target.searchParams.get("utm_source")).toBe("google");
    expect(target.searchParams.get("utm_medium")).toBe("cpc");
    expect(target.searchParams.get("utm_campaign")).toBe("dach-claude");
    expect(target.searchParams.get("gclid")).toBe("Cj0Test");
  });

  it("still knows the campaign on a second page whose address no longer names it", () => {
    openInNewTab(english());
    window.history.replaceState({}, "", "/de/features/claude-crm");

    const target = openInNewTab(english());

    expect(target.search).toBe(`?${CAMPAIGN}`);
  });
});
