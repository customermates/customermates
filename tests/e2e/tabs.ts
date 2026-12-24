import type { Page } from "@playwright/test";

/** What the browser does when somebody switches to another tab and back: the page turns hidden, then visible. */
export async function switchTabAndReturn(page: Page) {
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
}
