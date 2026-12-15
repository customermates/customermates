import { randomUUID } from "node:crypto";
import { presetId } from "../../features/records/crm-preset";
import { copyGenericWorkspace } from "../helpers/copy-generic-workspace";
import { applyConfigurableRecordsMigration, createLegacyMigrationDatabase } from "../helpers/legacy-migration-database";
import { legacyRecordFixture } from "../helpers/legacy-record-fixture";
import { appPath, appUrlPattern, publicPath, workspaceSlugOf } from "./app-paths";
import { test as base, expect, collectPageErrors } from "./fixtures";
import { removeBrowserWorkspace } from "./workspace";
import { openRecordDetails, recordRows } from "./record-rows";

const test = base.extend({
  workspace: async ({ database }, use) => {
    const upgrade = await createLegacyMigrationDatabase(process.env.CRM_E2E_DATABASE_URL);
    const legacy = await legacyRecordFixture(upgrade.client);
    const authUserId = randomUUID();
    const workspace = {
      companyId: legacy.companyId,
      userId: legacy.userId,
      authUserId,
      slug: "",
    };
    try {
      for (const dealId of [legacy.recordId, legacy.otherDeal])
        await legacy.insert("DealUser", { dealId, userId: legacy.userId });
      await upgrade.client.query(
        'UPDATE "User" SET "agreeToTerms" = true, "onboardingWizardCompletedAt" = NOW(), "displayLanguage" = \'en\', "formattingLocale" = \'en\', "agentCreditActivatedAt" = NOW() WHERE id = $1',
        [legacy.userId],
      );
      await upgrade.client.query(
        'INSERT INTO "AuthUser" (id, "companyId", email, name, "emailVerified", "updatedAt") SELECT $1, "companyId", email, \'Migration administrator\', true, NOW() FROM "User" WHERE id = $2',
        [authUserId, legacy.userId],
      );
      await upgrade.client.query(
        'INSERT INTO "Subscription" (id, "companyId", status, "updatedAt") VALUES ($1, $2, \'active\', NOW())',
        [randomUUID(), legacy.companyId],
      );
      await applyConfigurableRecordsMigration(upgrade.client);
      await copyGenericWorkspace(upgrade.client, database, legacy.companyId);
      workspace.slug = await workspaceSlugOf(database, legacy.companyId);
      await use(workspace);
    } finally {
      try {
        await removeBrowserWorkspace(database, workspace);
      } finally {
        await upgrade.close();
      }
    }
  },
});

test("opens upgraded records with persisted values, totals and links", async ({
  page,
  database,
  companyId,
  slug,
}, testInfo) => {
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const typeId = presetId(companyId, "deal");
  await page.goto(appPath(slug, `/records/${typeId}`));
  await expect(page.locator("header")).toContainText("Deals");
  await expect(recordRows(page).filter({ has: page.getByRole("button", { name: "More actions for Synthetic deal", exact: true, includeHidden: true }) })).toHaveCount(2);
  await openRecordDetails(page, "Synthetic deal");
  const drawer = page.getByRole("dialog", { name: "Deal", exact: true });
  await expect(drawer.getByRole("heading", { name: "Synthetic deal", exact: true })).toBeVisible();
  await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Synthetic deal");
  await expect(drawer.getByRole("textbox", { name: "Value", exact: true })).toHaveText("€2,600.00");
  await expect(drawer.getByRole("textbox", { name: "Weighted value", exact: true })).toHaveText("€1,560.00");
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Migrated deal edited");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await database.query(
            'SELECT COUNT(*)::integer AS count FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2 AND "textValue"=$3',
            [companyId, presetId(companyId, "deal.name"), "Migrated deal edited"],
          )
        ).rows[0].count,
    )
    .toBe(1);
  await page.screenshot({
    path: testInfo.outputPath("upgraded-deals.png"),
    fullPage: true,
    animations: "disabled",
  });
  const personType = presetId(companyId, "contact");
  const contacts = await page.goto(publicPath("/contacts"));
  expect(contacts?.status()).toBe(200);
  await expect(page).toHaveURL(appUrlPattern(slug, `/records/${personType}$`));
  await expect(page.locator("header")).toContainText("Contacts");
  const person = (
    await database.query('SELECT id FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 LIMIT 1', [
      companyId,
      personType,
    ])
  ).rows[0];
  await openRecordDetails(page, "Synthetic Person");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("link", { name: "Open page", exact: true }).click();
  await expect(page).toHaveURL(appUrlPattern(slug, `/records/${personType}/${person.id}$`));
  await expect(page.getByText("Organization A", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
