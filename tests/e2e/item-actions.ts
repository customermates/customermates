import { expect, test, type Locator, type Page } from "@playwright/test";

/*
 * Item menus follow one pattern (components/ui/item-actions.tsx): on a fine pointer the "···" trigger appears on
 * hover and right-click opens the same items at the pointer; on touch the trigger is always visible and a tap opens the
 * menu, as a long press does. In the sidebar and on e-mails (`hiddenOnTouch`) touch shows no trigger and the long press
 * is the way. Playwright cannot long-press on WebKit touch emulation (neither `click({ delay })` nor `tap()` holds a
 * touch), so there the helpers dispatch the `contextmenu` event the long press would end in. The shared component
 * handles that event exactly like a right-click, so both paths open the identical menu. Its `tap()` also leaves out the
 * click once the page has cancelled the touch, as the trigger of a menu does. Safari on a phone sends that click, so
 * there a click stands for the tap.
 */
export const FINE_HOVER = "(hover: hover) and (pointer: fine)";

export function usesTouch() {
  const use = test.info().project.use;
  return Boolean(use.hasTouch || use.isMobile);
}

async function tapTrigger(trigger: Locator) {
  const engine = trigger.page().context().browser()?.browserType().name();
  await (engine === "webkit" ? trigger.click() : trigger.tap());
}

export function itemArea(trigger: Locator) {
  return trigger.locator("xpath=ancestor-or-self::*[@data-item-actions][1]");
}

export async function openItemMenu(page: Page, trigger: Locator) {
  const area = itemArea(trigger);
  const menu = page.getByRole("menu");
  // A list that is still loading re-renders its rows and detaches a menu opened from them (Members on a fresh page).
  await page.waitForLoadState("networkidle");
  await expect(menu).toHaveCount(0);
  await expect(async () => {
    if (!(await menu.isVisible())) {
      if (usesTouch()) {
        if (await trigger.evaluate((element: HTMLElement) => element.offsetHeight > 1)) await tapTrigger(trigger);
        else await area.dispatchEvent("contextmenu");
      } else {
        await area.hover({ position: { x: 4, y: 4 } });
        await trigger.click();
      }
    }
    await expect(menu).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
  return menu;
}

export async function openItemContextMenu(page: Page, area: Locator) {
  await expect(page.getByRole("menu")).toHaveCount(0);
  if (usesTouch()) await area.dispatchEvent("contextmenu");
  else await area.click({ button: "right", position: { x: 8, y: 8 } });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

export async function runItemAction(page: Page, trigger: Locator, label: string) {
  // A list that is read again shows placeholders for a moment, and an open menu goes with its row; open it again.
  await expect(async () => {
    const menu = await openItemMenu(page, trigger);
    await menu.getByRole("menuitem", { name: label, exact: true }).click({ timeout: 3000 });
  }).toPass({ timeout: 30000 });
}

export async function itemMenuLabels(page: Page, menu: Locator) {
  const labels = await menu.getByRole("menuitem").allInnerTexts();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  return labels.map((label) => label.trim());
}

export async function expectTriggerVisuallyHidden(trigger: Locator) {
  await expect(trigger).toBeAttached();
  await expect
    .poll(() =>
      trigger.evaluate((element: HTMLElement) => {
        const style = getComputedStyle(element);
        return `${style.position} ${style.clipPath} ${style.opacity} ${element.offsetHeight}`;
      }),
    )
    .toBe("absolute inset(50%) 0 1");
}
