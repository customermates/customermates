import type { Page } from "@playwright/test";

import { expect } from "./fixtures";

// Public pages scroll inside their own scrollport, not the window. The ad consent bar stays out of
// the way while a hero or a main button lies where it would show, so a test that wants the choice
// scrolls past the hero and, when a button follows right below it, a little further.
export async function scrollPublicPage(page: Page, to: "past-hero" | "end" | "top", furtherPixels = 0): Promise<void> {
  await page.evaluate(
    ([target, further]) => {
      const hero = document.querySelector<HTMLElement>("[data-consent-keep-clear]");
      let scroller: HTMLElement | null = null;
      for (let node = (hero ?? document.querySelector("main"))?.parentElement; node; node = node.parentElement) {
        if (/(auto|scroll)/u.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) {
          scroller = node;
          break;
        }
      }
      const element = scroller ?? (document.scrollingElement as HTMLElement);
      if (target === "top") element.scrollTop = 0;
      else if (target === "end") element.scrollTop = element.scrollHeight;
      else element.scrollTop += Math.max(0, hero?.getBoundingClientRect().bottom ?? 0) + further;
    },
    [to, furtherPixels] as const,
  );
}

// The card opens only after hydration, when the scrollport no longer resets its position; then the
// bar shows once the page is scrolled past the hero.
export async function revealConsentBar(page: Page, to: "past-hero" | "end" = "past-hero"): Promise<void> {
  const card = page.getByTestId("ad-attribution-consent-card");
  await expect(card).toBeAttached();
  let furtherPixels = 0;
  await expect(async () => {
    await scrollPublicPage(page, to, furtherPixels);
    furtherPixels = 160;
    await expect(card).toBeVisible({ timeout: 1_000 });
  }).toPass();
}
