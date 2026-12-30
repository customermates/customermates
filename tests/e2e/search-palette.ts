import type { Page } from "@playwright/test";

import { expect } from "./fixtures";

export async function focusedSearchInput(page: Page) {
  const input = page.locator("#global-search-input input");
  await expect(input).toBeFocused();
  return input;
}

export async function openPalette(page: Page) {
  const input = page.locator("#global-search-input input");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(input).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
  return focusedSearchInput(page);
}
