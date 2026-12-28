import { expect, type Locator, type Page } from "@playwright/test";

import { itemMenuLabels, openItemMenu, runItemAction } from "./item-actions";

export function recordItem(page: Page, name: string) {
  return page
    .locator("tr, [data-row-id], [data-item-id]")
    .filter({ has: page.getByRole("button", { name: `More actions for ${name}`, exact: true, includeHidden: true }) })
    .first();
}

function moreActions(item: Locator, name: string) {
  return item.getByRole("button", { name: `More actions for ${name}`, exact: true });
}

export async function openRecordDetails(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await runRowAction(page, recordItem(page, name), name, "Open details");
}

/** The window with the details of a record or of a new one, whose name is that of the record. */
export function recordWindow(page: Page) {
  return page.getByRole("dialog").filter({ has: page.locator("[data-record-window]") });
}

export async function rowActionLabels(page: Page, item: Locator, name: string) {
  return itemMenuLabels(page, await openItemMenu(page, moreActions(item, name)));
}

export async function runRowAction(page: Page, item: Locator, name: string, label: string) {
  await runItemAction(page, moreActions(item, name), label);
}

export function rowActionFocusTarget(item: Locator, name: string) {
  return moreActions(item, name);
}

export async function runNamedRowAction(page: Page, scope: Locator, name: string, label: string) {
  const trigger = scope.getByRole("button", { name: `More actions for ${name}`, exact: true });
  await expect(trigger).toBeAttached();
  await runItemAction(page, trigger, label);
}

export async function editFormattedText(scope: Locator | Page, label: string) {
  const page = "page" in scope ? scope.page() : scope;
  await scope
    .locator("[data-formatted-text-field]")
    .filter({ has: page.getByRole("button", { name: `Edit ${label}`, exact: true }) })
    .locator("[data-formatted-text-area]")
    .click();
}

export function recordRows(scope: Locator | Page) {
  return scope.locator("tbody tr, [data-phone-rows] [data-row-id]");
}

/** What opens the row with that text in a list, in its table and in the rows of a phone. */
export function rowOpener(scope: Locator | Page, text: string) {
  return recordRows(scope)
    .filter({ hasText: text })
    .locator('[data-slot="data-row-open"], :scope > a[aria-label], :scope > button[aria-label]');
}

export async function recordRowName(row: Locator) {
  const open = row.locator('[data-slot="data-row-open"]');
  if (await open.count()) return (await open.first().innerText()).trim();
  const actions = row.locator("[data-item-actions-trigger]").first();
  if (await actions.count()) return (await actions.getAttribute("aria-label"))?.replace(/^More actions for /, "") ?? "";
  return (await row.locator(":scope > a[aria-label], :scope > button[aria-label]").first().getAttribute("aria-label")) ?? "";
}

export async function openRecordLink(target: Locator) {
  await target.click({ position: { x: 2, y: 2 } });
}

export function linkedRecordOpeners(drawer: Locator) {
  return drawer.locator('[data-linked-records-table] :is(a[data-slot="data-row-open"], [data-row-id] > a[aria-label])');
}

export async function linkedRecordNames(drawer: Locator) {
  return linkedRecordOpeners(drawer).evaluateAll((elements) =>
    elements.map((element) => (element.getAttribute("aria-label") ?? element.textContent ?? "").trim()),
  );
}
