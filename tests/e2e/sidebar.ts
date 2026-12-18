import type { Page } from "@playwright/test";

import { expect } from "./fixtures";
import { openItemMenu } from "./item-actions";

const APP_PAGE_READY = ["sidebar-trigger", "scroll-container"];

export async function openSidebar(page: Page, ready: readonly string[] = APP_PAGE_READY) {
  await page.waitForFunction(
    (ids) =>
      ids.every((id) => {
        const element = document.getElementById(id);
        return element !== null && Object.keys(element).some((key) => key.startsWith("__reactProps"));
      }),
    ready,
  );
  await page.waitForFunction(() => !document.querySelector('[data-mobile="true"][data-state="closed"]'));
  if (!(await page.locator("#nav-workspace-menu").isVisible())) await page.locator("#sidebar-trigger").click();
  await expect(page.locator("#nav-workspace-menu")).toBeVisible();
}

export async function openMenu(
  page: Page,
  trigger: "#nav-workspace-menu" | "#nav-personal-menu",
  ready?: readonly string[],
) {
  await page.waitForLoadState("networkidle");
  await openSidebar(page, ready);
  const menu = page.getByRole("menu");
  await expect(async () => {
    if (!(await menu.isVisible())) await page.locator(trigger).click();
    await expect(menu).toBeVisible({ timeout: 1000 });
    await expect(page.locator(trigger)).toHaveAttribute("aria-expanded", "true", { timeout: 1000 });
  }).toPass();
  return menu;
}

export async function openCustomize(page: Page) {
  const menu = await openMenu(page, "#nav-personal-menu");
  await menu.getByRole("menuitem", { name: "Customize sidebar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Customize sidebar" });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function sidebarOrder(page: Page) {
  return page
    .locator("[data-sidebar-section], [data-sidebar-top-level]")
    .evaluateAll((sections) =>
      sections.flatMap((section) => [
        ...(section.hasAttribute("data-sidebar-section")
          ? [`#${section.getAttribute("data-sidebar-section-label")}`]
          : []),
        ...[...section.querySelectorAll<HTMLElement>("[data-sidebar-item]")]
          .filter((item) => item.offsetParent !== null)
          .map((item) => item.querySelector("[data-sidebar-item-label]")?.textContent?.trim() ?? ""),
      ]),
    );
}

export function sidebarItem(page: Page, label: string) {
  return page.locator("[data-sidebar-item]").filter({ has: page.getByText(label, { exact: true }) });
}

export function sidebarSection(page: Page, label: string) {
  return page.locator(`[data-sidebar-section-label="${label}"]`);
}

export async function itemMenu(page: Page, label: string) {
  return openItemMenu(
    page,
    sidebarItem(page, label).getByRole("button", { name: `Options for ${label}`, exact: true }),
  );
}

export async function sectionMenu(page: Page, label: string) {
  return openItemMenu(
    page,
    sidebarSection(page, label).getByRole("button", { name: `Options for ${label}`, exact: true }),
  );
}
