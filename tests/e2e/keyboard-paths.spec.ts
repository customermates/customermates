import type { Locator, Page } from "@playwright/test";

import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { createRecord, postOk } from "./api";
import { companyPath } from "./app-paths";
import { configureSaveBar, openConfigure } from "./configure";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { openCustomize } from "./sidebar";
import { expectHydrated } from "./workspace-switching";

const { Common, Planner } = englishMessages;

/**
 * Presses Tab until the keyboard leaves the area or reaches the bar, and names every control that lay under the bar.
 * The panel of a tab and, in Firefox, a frame that scrolls take the keyboard too. They are higher than the window and
 * always reach below the bar, so only the controls in them count.
 */
async function walkAboveBar(page: Page, area: string, bar: Locator) {
  const covered = new Set<string>();
  let reached = 0;
  for (let step = 0; step < 90; step++) {
    await page.keyboard.press("Tab");
    const stop = await bar.evaluate((element, within) => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !focused.closest(within) || element.contains(focused)) return null;
      const surroundsControls = focused.getAttribute("role") === "tabpanel" || focused.tabIndex < 0;
      return {
        covered: !surroundsControls && focused.getBoundingClientRect().bottom > element.getBoundingClientRect().top + 1,
        name: focused.getAttribute("aria-label") ?? focused.textContent ?? "",
      };
    }, area);
    if (!stop) break;
    reached++;
    if (stop.covered) covered.add(stop.name);
  }
  return { covered: [...covered], reached };
}

test("the first key skips the sidebar and the next one reaches the page", async ({ page, companyId }) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  await expectHydrated(page.locator("#nav-workspace-menu"));

  const skip = page.getByRole("link", { name: Common.sidebar.skip, exact: true });
  const hidden = await skip.boundingBox();
  expect(Math.max(hidden?.width ?? 0, hidden?.height ?? 0)).toBeLessThanOrEqual(1);

  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  const shown = await skip.boundingBox();
  expect(Math.min(shown?.width ?? 0, shown?.height ?? 0)).toBeGreaterThan(20);
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();

  await page.keyboard.press("Tab");
  const reached = page.locator("#main-content").locator(":focus");
  await expect(reached).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Escape ends the moving of an entry and leaves the window open", async ({ page, companyId }) => {
  desktopOnly("A phone has no keyboard");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  await expectHydrated(page.locator("#nav-workspace-menu"));
  const dialog = await openCustomize(page);
  const handle = dialog.getByRole("button", { name: "Move Tasks", exact: true });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");
  await expect(handle).not.toHaveAttribute("aria-pressed", "true");
  await expect(dialog).toBeVisible();
  await expect(handle).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("the names of the sections are no stops of the keyboard while the sidebar is folded", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone has no folded sidebar");
  await page.goto(companyPath(companyId, "/dashboard"));
  await expectHydrated(page.locator("#nav-workspace-menu"));
  const names = page.locator("[data-sidebar-section-header] button[aria-expanded]");
  await expect(names.first()).toBeVisible();
  const count = await names.count();

  await page.locator("#sidebar-trigger").click();
  for (let index = 0; index < count; index++) await expect(names.nth(index)).toBeHidden();
});

test("Link opens with the first press while a text is not being edited yet", async ({ page, companyId }) => {
  desktopOnly("A phone has no keyboard");
  const errors = collectPageErrors(page);
  const { recordId, typeId } = await createRecord(page, companyId, "organization", { name: "Linked company" });
  await page.goto(companyPath(companyId, `/records/${typeId}/${recordId}`));
  const details = page.getByRole("main").locator('[data-detail-panel="details"]');
  await expectHydrated(details.getByRole("heading").getByRole("textbox", { name: "Name", exact: true }));
  await details.getByRole("button", { name: "Link", exact: true }).first().focus();
  await page.keyboard.press("Enter");

  const address = page.locator('[data-slot="popover-content"][data-editor-menu]').getByRole("textbox");
  await expect(address).toBeFocused();
  await page.keyboard.type("https://example.com");
  await expect(address).toHaveValue("https://example.com");
  expect(errors).toEqual([]);
});

test("the bar with Cancel and Save covers no control the keyboard reaches in Configure", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 560 });
  await openConfigure(page, presetId(companyId, "deal"));
  const description = page
    .getByRole("region", { name: "General", exact: true })
    .getByRole("textbox", { name: "Description", exact: true });
  await description.fill("Open opportunities");
  const bar = configureSaveBar(page);
  await expect(bar).toBeVisible();

  await page.locator("[data-configure-list-pane]").getByRole("tab", { name: "General", exact: true }).focus();
  const { covered, reached } = await walkAboveBar(page, "[data-configure-list-pane]", bar);
  expect(reached).toBeGreaterThan(5);
  expect(covered).toEqual([]);
  expect(errors).toEqual([]);
});

// Below 1,152 px of room the page of a record scrolls as one; above it the details scroll beside the activities.
for (const width of [1280, 1600]) {
  test(`the bar covers no control the keyboard reaches on a record page ${width} px wide`, async ({
    page,
    companyId,
  }) => {
    desktopOnly("A phone has no tab key");
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width, height: 560 });
    const { recordId, typeId } = await createRecord(page, companyId, "organization", { name: "Keyboard company" });
    await page.goto(companyPath(companyId, `/records/${typeId}/${recordId}`));
    const details = page.getByRole("main").locator('[data-detail-panel="details"]');
    const name = details.getByRole("heading").getByRole("textbox", { name: "Name", exact: true });
    await expectHydrated(name);
    await name.fill("Keyboard company at work");
    const bar = page.getByRole("main").locator('[data-slot="unsaved-changes-bar"]');
    await expect(bar).toBeVisible();

    const { covered, reached } = await walkAboveBar(page, '[data-detail-panel="details"]', bar);
    expect(reached).toBeGreaterThan(5);
    expect(covered).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the bar covers no control the keyboard reaches in the window of a new entry", async ({ page, companyId }) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}`));
  await page.locator("#records-add").click();
  const dialog = page.getByRole("dialog", { name: "New Organization", exact: true });
  await expect(dialog.getByRole("textbox", { name: "Name", exact: false })).toBeFocused();
  await page.keyboard.type("Keyboard company");
  const bar = dialog.locator('[data-slot="unsaved-changes-bar"]');
  await expect(bar).toBeVisible();

  const { covered, reached } = await walkAboveBar(page, '[role="dialog"]', bar);
  expect(reached).toBeGreaterThan(5);
  expect(covered).toEqual([]);
  expect(errors).toEqual([]);
});

test("closing a window of the calendar gives the keyboard back to its button", async ({ page, companyId }) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  const { revision } = await postOk(page, "/api/v1/model/read", {});
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          id: randomUUID(),
          typeId: presetId(companyId, "deal"),
          label: "Expected close",
          valueType: "date",
          position: 20,
          options: [],
          required: false,
          archived: false,
          behavior: { kind: "input" },
        },
      },
    ],
  });
  await page.goto(companyPath(companyId, "/calendar"));
  const add = page.locator("header").getByRole("button", { name: Planner.addSource, exact: true });
  await expectHydrated(add);
  await expect(add).toBeEnabled();
  await add.press("Enter");
  const dialog = page.getByRole("dialog", { name: Planner.addSource, exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(errors).toEqual([]);
});
