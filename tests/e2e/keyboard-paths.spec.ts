import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { companyPath } from "./app-paths";
import { configureSaveBar, openConfigure } from "./configure";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { expectHydrated } from "./workspace-switching";

const { Common, Planner } = englishMessages;

test("the first key skips the sidebar and the next one reaches the page", async ({ page, companyId }) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  await expectHydrated(page.locator("#nav-workspace-menu"));

  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: Common.sidebar.skip, exact: true });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();

  await page.keyboard.press("Tab");
  const reached = page.locator("#main-content").locator(":focus");
  await expect(reached).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the bar with Cancel and Save covers no control the keyboard reaches", async ({ page, companyId }) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 560 });
  await openConfigure(page, presetId(companyId, "deal"));
  const description = page
    .getByRole("region", { name: "General", exact: true })
    .getByRole("textbox", { name: "Description", exact: true });
  await description.fill("Open opportunities");
  await expect(configureSaveBar(page)).toBeVisible();

  const covered = new Set<string>();
  let reached = 0;
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press("Tab");
    const stop = await configureSaveBar(page).evaluate((bar) => {
      const focused = document.activeElement;
      if (!focused?.closest("[data-configure-list-pane]")) return null;
      const box = focused.getBoundingClientRect();
      const top = bar.getBoundingClientRect().top;
      return { covered: box.bottom > top + 1, name: focused.getAttribute("aria-label") ?? focused.textContent };
    });
    if (!stop) break;
    reached++;
    if (stop.covered) covered.add(stop.name ?? "");
  }
  expect(reached).toBeGreaterThanOrEqual(5);
  expect([...covered]).toEqual([]);
  expect(errors).toEqual([]);
});

test("closing a window of the calendar gives the keyboard back to its button", async ({
  page,
  database,
  companyId,
}) => {
  desktopOnly("A phone has no tab key");
  const errors = collectPageErrors(page);
  const model = await readModel(database, companyId);
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          id: randomUUID(),
          typeId: presetId(companyId, "deal"),
          label: "Due on",
          valueType: "date",
          required: false,
          multiple: false,
          behavior: { kind: "input" },
          archived: false,
          options: [],
          position: 100,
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
