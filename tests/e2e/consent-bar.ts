import type { Page } from "@playwright/test";

import { expect } from "./fixtures";

// Public pages scroll inside their own scrollport, not the window. On a phone the ad consent bar
// stays out of the way while the hero is on screen, so a test that wants the choice scrolls past it.
export async function scrollPublicPage(page: Page, to: "past-hero" | "end" | "top"): Promise<void> {
  await page.evaluate((target) => {
    const hero = document.querySelector<HTMLElement>("[data-consent-keep-clear]");
    let scroller: HTMLElement | null = null;
    for (let node = (hero ?? document.querySelector("main"))?.parentElement; node; node = node.parentElement) {
      if (/(auto|scroll)/u.test(getComputedStyle(node).overflowY)) {
        scroller = node;
        break;
      }
    }
    const element = scroller ?? (document.scrollingElement as HTMLElement);
    if (target === "top") element.scrollTop = 0;
    else if (target === "end") element.scrollTop = element.scrollHeight;
    else if (hero) element.scrollTop += Math.max(0, hero.getBoundingClientRect().bottom);
  }, to);
}

// The card opens only after hydration, when the scrollport no longer resets its position; then the
// bar shows once the page is scrolled past the hero.
export async function revealConsentBar(page: Page, to: "past-hero" | "end" = "past-hero"): Promise<void> {
  const card = page.getByTestId("ad-attribution-consent-card");
  await expect(card).toBeAttached();
  await expect(async () => {
    await scrollPublicPage(page, to);
    await expect(card).toBeVisible({ timeout: 1_000 });
  }).toPass();
}
