import type { Page } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { createRecord } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { smallTargets } from "./layout-checks";

const LEAST_CONTROLS = 20;

async function expectRoomForClicks(page: Page, place: string) {
  const { measured, small } = await smallTargets(page.locator("body"));
  expect.soft(measured, `controls ${place}`).toBeGreaterThan(LEAST_CONTROLS);
  expect.soft(small, place).toEqual([]);
}

test("small buttons, boxes and chips take a click in an area of 24 px", async ({ page, companyId }) => {
  desktopOnly("The areas are the same in every browser, and a phone shows rows without small buttons");
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);
  const id = (key: string) => presetId(companyId, key);
  const organization = await createRecord(page, companyId, "organization", { name: "Small target organization" });
  const person = await createRecord(
    page,
    companyId,
    "contact",
    { firstName: "Small target person" },
    { links: [{ relationId: id("contact.organizations"), direction: "outgoing", record: organization }] },
  );

  await page.goto(companyPath(companyId, `/records/${id("contact")}?viewMode=table`));
  const row = page.getByRole("row").filter({ hasText: "Small target person" });
  await expect(row.getByRole("button", { name: "Small target organization" })).toBeVisible();
  await expectRoomForClicks(page, "in a list");

  await page.goto(companyPath(companyId, `/records/${id("contact")}/${person.recordId}`));
  await expect(page.locator("[data-pin-chip]")).toBeVisible();
  await expectRoomForClicks(page, "on a record");

  await page.goto(companyPath(companyId, "/calendar"));
  await expect(page.getByRole("button", { name: "Next period", exact: true })).toBeVisible();
  await expectRoomForClicks(page, "in the calendar");
  expect(errors).toEqual([]);
});
