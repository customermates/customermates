import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";
import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { companyPath } from "./app-paths";
import { openConfigure, openConfigureRow, openDrawerTab, saveDrawer, selectConfigureList } from "./configure";
import { desktopOnly, expect, test } from "./fixtures";
import { openRecordDetails, openRecordLink, recordItem } from "./record-rows";

async function useLiveUnitPrice(page: Page, database: Client, companyId: string) {
  const id = (key: string) => presetId(companyId, key);
  const model = await readModel(database, companyId);
  const field = model.fields.find((entry) => entry.id === id("lineItem.effectivePrice"));
  if (!field) throw new Error("No unit price");
  const { archived: _archived, publishedSummary: _publishedSummary, ...definition } = field;
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          ...definition,
          behavior: {
            kind: "formula",
            expression: {
              kind: "related",
              relationId: id("lineItem.service"),
              direction: "outgoing",
              reducer: "one",
              expression: { kind: "field", fieldId: id("service.amount") },
            },
          },
        },
      },
    ],
  });
}

test("a line item keeps the price it had when its service was chosen", async ({ page, database, companyId }) => {
  desktopOnly("Line items are edited in a second drawer on desktop");
  test.setTimeout(300_000);
  const id = (key: string) => presetId(companyId, key);
  const dialogs = page.getByRole("dialog");
  const add = async (list: string, name: string, price?: string) => {
    await page.goto(companyPath(companyId, `/records/${id(list)}`));
    await page.locator("#records-add").click();
    await dialogs.getByRole("textbox", { name: "Name", exact: false }).fill(name);
    if (price) await dialogs.getByRole("textbox", { name: "Price", exact: false }).fill(price);
    await dialogs.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialogs).not.toBeVisible();
  };
  const openDeal = async (deal: string) => {
    await page.goto(companyPath(companyId, `/records/${id("deal")}`));
    await openRecordDetails(page, deal);
    await expect(dialogs.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
  };
  const editLine = async (line: string, edit: (child: Locator) => Promise<void>) => {
    // A nested create or save reloads the deal; until that reload lands it is read-only and a row click is lost.
    await expect(dialogs.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
    await openRecordLink(recordItem(page, line));
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2);
    await edit(dialogs.last());
    await dialogs.last().getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(1);
    await expect(dialogs.getByRole("button", { name: "Add Line item", exact: true })).toBeVisible();
  };
  const choose = async (child: Locator, service: string) => {
    await child.getByRole("combobox", { name: "Service", exact: true }).click();
    await page.getByRole("option", { name: service, exact: true }).click();
  };
  const addLine = async (line: string, service: string, price?: string) => {
    await dialogs.getByRole("button", { name: "Add Line item", exact: true }).click();
    await dialogs.getByRole("textbox", { name: "Add Line item", exact: true }).fill(line);
    await page.keyboard.press("Enter");
    await expect(recordItem(page, line)).toBeVisible();
    await editLine(line, async (child) => {
      await child.getByRole("textbox", { name: "Quantity", exact: false }).fill("2");
      await choose(child, service);
      if (price) await child.getByRole("textbox", { name: /^Unit price/ }).fill(price);
    });
  };
  const setPrice = async (service: string, price: string) => {
    await page.goto(companyPath(companyId, `/records/${id("service")}`));
    await openRecordDetails(page, service);
    await dialogs.getByRole("textbox", { name: "Price", exact: false }).fill(price);
    await dialogs.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialogs).not.toBeVisible();
  };
  const values = async (list: string, field: string) =>
    Object.fromEntries(
      (
        await database.query(
          `SELECT name."textValue" AS name, trim_scale(v."decimalValue")::text AS value
           FROM "CrmRecord" r
           JOIN "RecordValue" name ON name."companyId"=r."companyId" AND name."recordId"=r.id AND name."fieldId"=$3
           LEFT JOIN "RecordValue" v ON v."companyId"=r."companyId" AND v."recordId"=r.id AND v."fieldId"=$4
           WHERE r."companyId"=$1 AND r."typeId"=$2 AND r."deletedAt" IS NULL ORDER BY 1`,
          [companyId, id(list), id(`${list}.name`), id(`${list}.${field}`)],
        )
      ).rows.map((row) => [row.name, row.value]),
    );
  const lines = () => values("lineItem", "effectivePrice");
  const deals = () => values("deal", "totalValue");

  await useLiveUnitPrice(page, database, companyId);
  await add("service", "Consulting", "100");
  await add("service", "Workshop", "500");
  await add("deal", "Won deal");
  await openDeal("Won deal");
  await addLine("Old line", "Consulting");
  await expect.poll(deals).toEqual({ "Won deal": "200" });

  await openConfigure(page);
  await selectConfigureList(page, "Line items");
  await openConfigureRow(page, "Fields", "Unit price");
  await openDrawerTab(page, "More options");
  await dialogs.getByRole("combobox", { name: "Updates", exact: true }).click();
  await page.getByRole("option", { name: "Saved when a linked record is chosen", exact: true }).click();
  await dialogs.getByRole("switch", { name: "Let people type over it", exact: true }).click();
  await saveDrawer(page);
  await setPrice("Consulting", "120");
  expect(await lines()).toEqual({ "Old line": "100" });
  expect(await deals()).toEqual({ "Won deal": "200" });

  await add("deal", "New deal");
  await openDeal("New deal");
  await addLine("Plain line", "Consulting");
  await addLine("Typed line", "Consulting", "90");
  await addLine("Swapped line", "Consulting", "80");
  await setPrice("Consulting", "150");
  expect(await lines()).toEqual({ "Old line": "100", "Plain line": "120", "Typed line": "90", "Swapped line": "80" });
  expect(await deals()).toEqual({ "Won deal": "200", "New deal": "580" });

  await openDeal("New deal");
  await editLine("Swapped line", (child) => choose(child, "Workshop"));
  await editLine("Typed line", (child) => child.getByRole("textbox", { name: "Quantity", exact: false }).fill("3"));
  await expect
    .poll(lines)
    .toEqual({ "Old line": "100", "Plain line": "120", "Typed line": "90", "Swapped line": "500" });
  await expect.poll(deals).toEqual({ "Won deal": "200", "New deal": "1510" });
});
