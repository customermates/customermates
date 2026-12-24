import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { expect } from "./fixtures";

/** What leads to an action of the top bar: its own button, or on a phone the menu that holds it. */
function topBarControls(page: Page, name: string) {
  const bar = page.locator("header.sticky");
  return {
    button: bar.getByRole("button", { name, exact: true }),
    more: bar.getByRole("button", { name: englishMessages.Common.actions.moreActions, exact: true }),
  };
}

/**
 * Clicks the control that leads to the action and says whether it was the menu. The bar folds when the window becomes
 * narrow and when Mate turns out to be available, so a control that goes away meanwhile is looked up again.
 */
async function clickTopBarControl(page: Page, name: string) {
  const { button, more } = topBarControls(page, name);
  let folded = false;
  let clicked = false;
  await expect(async () => {
    if (clicked && (await page.getByRole("menu").first().isVisible())) return;
    await expect(button.or(more).first()).toBeVisible();
    folded = !(await button.isVisible());
    clicked = true;
    await (folded ? more : button).click({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  return folded;
}

export async function chooseTopBarAction(page: Page, name: string) {
  if (!(await clickTopBarControl(page, name))) return;
  const row = page.getByRole("menuitem", { name, exact: true });
  const toggle = page.getByRole("menuitemcheckbox", { name, exact: true });
  await row.or(toggle).click();
}

export async function openShareMenu(page: Page) {
  await clickTopBarControl(page, englishMessages.DataView.share.menu);
}

export async function expectTopBarFocus(page: Page, name: string) {
  const { button, more } = topBarControls(page, name);
  await expect(async () => {
    await expect((await button.isVisible()) ? button : more).toBeFocused({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
}
