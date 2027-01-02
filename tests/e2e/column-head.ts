import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { expect } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

const { DataView } = englishMessages;

export const columnHead = (page: Page, column: string) => page.getByRole("columnheader", { name: column, exact: true });

export const columnName = (page: Page, column: string) => columnHead(page, column).getByRole("button");

export const columnEdge = (page: Page, column: string) =>
  columnHead(page, column).locator('[data-slot="column-resize-handle"]');

/** Opens the menu of a column with the keyboard alone, as on a row: the name of the column has the focus. */
export async function openColumnMenu(page: Page, column: string) {
  const name = columnName(page, column);
  await expectHydrated(name);
  await name.focus();
  await expect(name).toBeFocused();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Starts "Change width" and hands back the edge, which has the focus and takes the arrow keys. */
export async function startColumnWidth(page: Page, column: string) {
  const menu = await openColumnMenu(page, column);
  await menu.getByRole("menuitem", { name: DataView.changeWidth, exact: true }).press("Enter");
  const edge = columnEdge(page, column);
  await expect(edge).toBeFocused();
  await expect(edge).toHaveRole("separator");
  return edge;
}

export async function changeColumnWidth(page: Page, column: string, keys: readonly string[]) {
  const edge = await startColumnWidth(page, column);
  for (const key of keys) await edge.press(key);
  await edge.press("Enter");
  await expect(columnName(page, column)).toBeFocused();
}
