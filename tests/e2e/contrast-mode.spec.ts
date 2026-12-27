import type { Locator } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { openMenu } from "./sidebar";
import { e2eAppMode } from "./workspace-switching";

const colour = (part: Locator, property: "backgroundColor" | "borderBottomColor") =>
  part.evaluate((element, name) => getComputedStyle(element)[name], property);

test("the contrast mode of the system keeps what only a colour said before", async ({
  page,
  companyId,
  browserName,
}) => {
  desktopOnly("The contrast themes belong to a computer");
  const errors = collectPageErrors(page);
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(companyPath(companyId, "/settings/profile"));

  const current = page.locator('a[aria-current="page"]:visible').first();
  const other = page.locator('a[href*="/settings/"]:not([aria-current]):visible').first();
  await expect(current, "the open page").toHaveCSS("border-bottom-width", "4px");
  await expect(other).not.toHaveCSS("border-bottom-width", "4px");

  const shortcuts = (await openMenu(page, "#nav-personal-menu")).getByRole("menuitem", { name: "Keyboard shortcuts" });
  await shortcuts.click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog.getByRole("heading", { name: "Keyboard shortcuts" }), "read out once").toHaveCount(1);

  const control = dialog.getByRole("switch").first();
  const thumb = control.locator('[data-slot="switch-thumb"]');
  const seen = async () => ({
    track: await colour(control, "backgroundColor"),
    thumb: await colour(thumb, "backgroundColor"),
  });
  const before = await seen();
  expect(before.thumb, "the thumb stands out from its track").not.toBe(before.track);
  await control.click();
  await expect
    .poll(async () => (await seen()).track, "on and off differ in more than the place")
    .not.toBe(before.track);
  const after = await seen();
  expect(after.thumb).not.toBe(after.track);
  await page.screenshot({ path: test.info().outputPath("contrast-switch.png"), animations: "disabled" });
  await control.click();
  await expect.poll(async () => (await seen()).track).toBe(before.track);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  await expect(page.locator("#records-add"), "a filled button has a frame").toHaveCSS("border-top-width", "1px");
  // Mate runs in the cloud only. Safari does not know the property and leaves the colours of a page alone.
  if (e2eAppMode() !== "self-hosted" && browserName !== "webkit")
    await expect(page.locator("[data-mate-orb]:visible").first()).toHaveCSS("forced-color-adjust", "none");
  await page.screenshot({ path: test.info().outputPath("contrast-list.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});
