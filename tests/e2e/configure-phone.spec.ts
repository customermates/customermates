import type { Page } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { RecordModelSchema } from "../../features/records/record-model.schema";
import { readModel } from "./api";
import { companyPath } from "./app-paths";
import { backToConfigureGraph, configureDrawer, configureListCard, configureTopBar } from "./configure";
import { collectPageErrors, expect, test } from "./fixtures";

const LISTS = "[data-configure-lists]";
const MAP = "[data-configure-graph], [data-configure-graph-loading]";

test.use({
  viewport: { width: 390, height: 844 },
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
});

async function expectNothingWider(page: Page) {
  const wider = await page.evaluate(
    (selector) =>
      [document.documentElement, document.querySelector(selector)!].map(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    LISTS,
  );
  expect(wider).toEqual([0, 0]);
}

test("on a phone the data model is a list from the first HTML on, and a tap opens a list and leads back", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const dealId = presetId(companyId, "deal");
  // Chromium sends the hint of a computer with the user agent of a phone.
  await page.setExtraHTTPHeaders({ "sec-ch-ua-mobile": "?1" });
  await page.addInitScript((selector) => {
    const seen = globalThis as typeof globalThis & { mapSeen: boolean };
    seen.mapSeen = false;
    new MutationObserver(() => {
      seen.mapSeen ||= document.querySelector(selector) !== null;
    }).observe(document, { childList: true, subtree: true });
  }, MAP);
  await page.goto(companyPath(companyId, "/configure"));

  const lists = page.locator(LISTS);
  await expect(lists.locator("[data-configure-list] [data-configure-list-name]")).toHaveText([
    "Contacts",
    "Organizations",
    "Deals",
    "Line items",
    "Services",
    "Tasks",
  ]);
  const deals = configureListCard(page, "Deals");
  await expect(deals).toContainText(/\d+ fields/);
  await expect(deals).toContainText("Organizations");
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => (globalThis as typeof globalThis & { mapSeen: boolean }).mapSeen)).toBe(false);
  await expectNothingWider(page);

  await deals.click();
  await expect(page).toHaveURL(new RegExp(`typeId=${dealId}`));
  await expect(page.getByRole("heading", { level: 1, name: "Deals", exact: true })).toBeVisible();
  await page.goBack();
  await expect(lists).toBeVisible();
  await deals.click();
  await expect(page.locator("[data-configure-list-pane]")).toBeVisible();
  await backToConfigureGraph(page);
  await expect(lists).toBeVisible();

  await configureTopBar(page).getByRole("button", { name: "New list", exact: true }).click();
  await expect(configureDrawer(page).getByText("New list", { exact: true }).first()).toBeVisible();
  await configureDrawer(page).getByRole("button", { name: "Cancel", exact: true }).first().click();
  await expect(configureDrawer(page)).not.toBeVisible();

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator("[data-configure-graph] [data-configure-node]")).toHaveCount(6);
  await expect(lists).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("on a phone long names without a space stay within the page, and the connected lists end after three lines", async ({
  page,
  database,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const model = await readModel(database, companyId);
  const longModel = RecordModelSchema.parse({
    ...model,
    types: model.types.map((type) => ({
      ...type,
      pluralLabel: `${type.pluralLabel.replaceAll(" ", "")}${"documentation".repeat(5)}`,
    })),
  });
  await database.query('UPDATE "RecordSchemaRevision" SET snapshot=$1 WHERE "companyId"=$2 AND revision=$3', [
    JSON.stringify(longModel),
    companyId,
    model.revision,
  ]);

  await page.goto(companyPath(companyId, "/configure"));
  const connected = page.locator(`[data-configure-list="${presetId(companyId, "deal")}"] a > span > span`).last();
  await expect(connected).toContainText("Organizationsdocumentation");
  await expectNothingWider(page);
  const { lines, cut } = await connected.evaluate((element) => ({
    lines: Math.round(element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight)),
    cut: element.scrollHeight > element.clientHeight,
  }));
  expect({ lines, cut }).toEqual({ lines: 3, cut: true });
  expect(errors).toEqual([]);
});
