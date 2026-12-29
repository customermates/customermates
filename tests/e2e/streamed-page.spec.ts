import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

type HeldFrames = typeof globalThis & { showFrames: () => void };

/** Until `showFrames` runs, the page draws nothing, as in a tab in the background or on a busy phone. */
function holdFrames() {
  const requestFrame = window.requestAnimationFrame.bind(window);
  const waiting: FrameRequestCallback[] = [];
  let held = true;
  window.requestAnimationFrame = (callback) => (held ? waiting.push(callback) : requestFrame(callback));
  (globalThis as HeldFrames).showFrames = () => {
    held = false;
    waiting.forEach(requestFrame);
  };
}

test("a page is there once when the window is not as wide as the server assumed and the first frame comes late", async ({
  page,
  companyId,
}, { project }) => {
  const errors = collectPageErrors(page);
  const phone = Boolean(project.use.isMobile);
  const emails = page.locator("#notification-preferences");
  await page.setViewportSize(phone ? { width: 844, height: 390 } : { width: 500, height: 844 });
  await page.addInitScript(holdFrames);
  await page.goto(companyPath(companyId, "/settings/profile"));

  // The column of the sidebar follows the real width, so the app runs by now.
  await expect(page.locator('aside[data-slot="sidebar"]')).toHaveCount(phone ? 1 : 0);
  await expectHydrated(page.locator('[data-slot="sidebar-trigger"]').first());
  await expect(emails).toHaveCount(1);
  await expect(emails).toBeHidden();

  await page.evaluate(() => (globalThis as HeldFrames).showFrames());
  await expect(emails).toBeVisible();
  await expect(emails).toHaveCount(1);
  await expectHydrated(emails.getByRole("tab").first());
  expect(errors).toEqual([]);
});
