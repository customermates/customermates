import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

/** Opens a popover with the keyboard, walks forward and back inside it and leaves it with Escape. */
export async function walkPopover(page: Page, opener: Locator, onOpen?: (popover: Locator) => Promise<void>) {
  const popover = page.locator('[data-slot="popover-content"]');
  const holdsFocus = () => popover.evaluate((element) => element.contains(document.activeElement));

  await expectHydrated(opener);
  // While the page still wakes up, a key pressed right away can be lost.
  await expect(async () => {
    await opener.press("Enter");
    await expect(popover).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect.poll(holdsFocus, "the popover takes the focus").toBe(true);
  await onOpen?.(popover);
  for (const key of ["Tab", "Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await holdsFocus(), `the focus stays in the popover after ${key}`).toBe(true);
  }
  // A hint on the focused button closes with the first Escape, the popover with the next.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(opener).toBeFocused();
}
