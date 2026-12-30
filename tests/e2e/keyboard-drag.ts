import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures";

const liveRegionText = (page: Page) =>
  page
    .locator('[id^="DndLiveRegion"]')
    .evaluateAll((regions) => regions.map((region) => region.textContent ?? "").join("\n"));

/**
 * Picks an entry up with the keyboard and waits until it takes the next key: dnd-kit listens for it from a timer that
 * it sets while the entry is picked up, so a timer set after that comes later. Returns what a screen reader said.
 */
export async function pickUpWithKeyboard(page: Page, handle: Locator) {
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => liveRegionText(page)).not.toBe("");
  await handle.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve()))),
      ),
  );
  return liveRegionText(page);
}

/** Picks an entry up with the keyboard, moves it by one key and drops it. Returns what a screen reader said about the move. */
export async function moveWithKeyboard(
  page: Page,
  handle: Locator,
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight",
) {
  const pickedUp = await pickUpWithKeyboard(page, handle);
  await page.keyboard.press(key);
  await expect
    .poll(() => liveRegionText(page), { message: "the keyboard move is announced before the drop" })
    .not.toBe(pickedUp);
  const moved = await liveRegionText(page);
  await page.keyboard.press("Space");
  await expect(handle).not.toHaveAttribute("aria-pressed", "true");
  return moved;
}
