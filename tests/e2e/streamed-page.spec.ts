import type { Page, TestInfo } from "@playwright/test";

import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

type HeldFrames = typeof globalThis & { showFrames: () => void; mostCopies: number };

const EMAILS = "#notification-preferences";

/**
 * Until `showFrames` runs, the page draws nothing, as in a tab in the background or on a busy phone. `mostCopies` is
 * the most elements that matched the selector at the same time.
 */
function holdFrames(selector: string) {
  const held = globalThis as HeldFrames;
  const requestFrame = window.requestAnimationFrame.bind(window);
  const cancelFrame = window.cancelAnimationFrame.bind(window);
  const waiting = new Map<number, FrameRequestCallback>();
  let holding = true;
  let lastId = 0;
  window.requestAnimationFrame = (callback) => {
    if (!holding) return requestFrame(callback);
    lastId -= 1;
    waiting.set(lastId, callback);
    return lastId;
  };
  window.cancelAnimationFrame = (id) => {
    if (!waiting.delete(id)) cancelFrame(id);
  };
  held.showFrames = () => {
    holding = false;
    waiting.forEach((callback) => requestFrame(callback));
    waiting.clear();
  };
  held.mostCopies = 0;
  new MutationObserver(() => {
    held.mostCopies = Math.max(held.mostCopies, document.querySelectorAll(selector).length);
  }).observe(document, { childList: true, subtree: true });
}

/** Opens a page in a window that is not as wide as the server assumed: a phone held sideways, a narrow window. */
async function expectOnePage(page: Page, companyId: string, { project }: TestInfo) {
  const phone = Boolean(project.use.isMobile);
  const errors = collectPageErrors(page);
  const emails = page.locator(EMAILS);
  await page.setViewportSize(phone ? { width: 844, height: 390 } : { width: 500, height: 844 });
  await page.addInitScript(holdFrames, EMAILS);
  await page.goto(companyPath(companyId, "/settings/profile"));

  // The column of the sidebar follows the real width once the effects of the first render have run.
  await expect(page.locator('aside[data-slot="sidebar"]')).toHaveCount(phone ? 1 : 0);
  await expect(emails).toHaveCount(1);
  await expect(emails).toBeHidden();

  await page.evaluate(() => (globalThis as HeldFrames).showFrames());
  await expect(emails).toBeVisible();
  await expectHydrated(emails.getByRole("tab").first());
  expect(await page.evaluate(() => (globalThis as HeldFrames).mostCopies)).toBe(1);
  expect(errors).toEqual([]);
}

test("a page is there once when the window is not as wide as the server assumed and the first frame comes late", async ({
  page,
  companyId,
}, info) => {
  await expectOnePage(page, companyId, info);
});

test("a page is there once when the theme is not that of the system and the first frame comes late", async ({
  page,
  companyId,
}, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await expectOnePage(page, companyId, info);
});
