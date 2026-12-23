import type { Locator, Page } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

const LINE_REACH = 4;

/** Reaches a filled control as the keyboard does and expects the whole line around it. */
async function expectKeyboardLine(page: Page, control: Locator) {
  await page.keyboard.press("Shift");
  await control.focus();
  const ring = await control.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ring)";
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  await expect(control).toHaveCSS("outline-style", "solid");
  await expect(control).toHaveCSS("outline-width", "2px");
  await expect(control).toHaveCSS("outline-offset", "2px");
  await expect(control).toHaveCSS("outline-color", ring);

  const cuttingEdges = await control.evaluate((element, reach) => {
    const box = element.getBoundingClientRect();
    const edges: string[] = [];
    for (let above = element.parentElement; above && above !== document.body; above = above.parentElement) {
      const style = getComputedStyle(above);
      const frame = above.getBoundingClientRect();
      const across =
        style.overflowX !== "visible" && (box.left - reach < frame.left || box.right + reach > frame.right);
      const down = style.overflowY !== "visible" && (box.top - reach < frame.top || box.bottom + reach > frame.bottom);
      if (across || down) edges.push(`${above.tagName.toLowerCase()} ${above.className}`);
    }
    return edges;
  }, LINE_REACH);
  expect(cuttingEdges, "the edges that cut the line").toEqual([]);
}

test("the boxes and buttons of a list show where the keyboard is", async ({ page, companyId }) => {
  desktopOnly("A phone shows rows without boxes and has no tab key");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "service")}`));
  const add = page.locator("#records-add");
  await expectHydrated(add);
  await expectKeyboardLine(page, add);
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Service", exact: true });
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Marked service");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  const box = page.getByRole("row").filter({ hasText: "Marked service" }).getByRole("checkbox");
  await expectKeyboardLine(page, box);
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await expectKeyboardLine(page, box);
  await expectKeyboardLine(page, page.getByRole("checkbox", { name: "Select all rows", exact: true }));

  await page.locator("#mass-delete").click();
  const confirm = page.getByRole("alertdialog").locator("#confirm-delete");
  await expect(confirm).toBeEnabled();
  await expectKeyboardLine(page, confirm);
  expect(errors).toEqual([]);
});

test("a switch shows where the keyboard is, on and off", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/settings/general"));
  const control = page.locator("#settings-general-public-links");
  await expectHydrated(control);
  const checked = await control.isChecked();
  await expectKeyboardLine(page, control);
  await page.keyboard.press("Space");
  await expect(control).toBeChecked({ checked: !checked });
  await expect(control).toBeEnabled();
  await expectKeyboardLine(page, control);
  expect(errors).toEqual([]);
});

test("the calendar to jump to a date opens on its day, and one sees it", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/calendar"));
  const jump = page.locator("[data-planner-jump]");
  await expectHydrated(jump);
  await jump.focus();
  await page.keyboard.press("Enter");
  const day = page.locator('[role="grid"] [data-selected-single="true"]');
  await expect(day).toBeFocused();
  await expectKeyboardLine(page, day);
  expect(errors).toEqual([]);
});
