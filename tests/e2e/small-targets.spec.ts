import { randomUUID } from "node:crypto";

import { presetId } from "../../features/records/crm-preset";
import { postOk } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { smallTargets } from "./layout-checks";

test("small buttons, boxes and chips take a click in an area of 24 px", async ({ page, companyId }) => {
  desktopOnly("The areas are the same in every browser, and a phone shows rows without small buttons");
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);
  const id = (key: string) => presetId(companyId, key);
  const { revision } = await postOk(page, "/api/v1/model/read", {});
  const create = async (type: string, field: string, value: string, links: unknown[] = []) => {
    const created = await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "create",
        typeId: id(type),
        fields: [{ fieldId: id(`${type}.${field}`), value: { kind: "text", value } }],
        links,
      },
    });
    return created.refs[0];
  };
  const organization = await create("organization", "name", "Small target organization");
  const person = await create("contact", "firstName", "Small target person", [
    { relationId: id("contact.organizations"), direction: "outgoing", record: organization },
  ]);

  await page.goto(companyPath(companyId, `/records/${id("contact")}?viewMode=table`));
  const row = page.getByRole("row").filter({ hasText: "Small target person" });
  await expect(row.getByRole("button", { name: "Small target organization" })).toBeVisible();
  expect.soft(await smallTargets(page.locator("body")), "in a list").toEqual([]);

  await page.goto(companyPath(companyId, `/records/${id("contact")}/${person.recordId}`));
  await expect(page.locator("[data-pin-chip]")).toBeVisible();
  expect.soft(await smallTargets(page.locator("body")), "on a record").toEqual([]);

  await page.goto(companyPath(companyId, "/calendar"));
  await expect(page.getByRole("button", { name: "Next period", exact: true })).toBeVisible();
  expect.soft(await smallTargets(page.locator("body")), "in the calendar").toEqual([]);
  expect(errors).toEqual([]);
});
