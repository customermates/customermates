import { randomUUID } from "node:crypto";

import { presetId } from "../../features/records/crm-preset";
import { createRecord } from "./api";
import { companyPath, companyUrlPattern } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { openRecordDetails, recordWindow } from "./record-rows";
import { holdServerActions, serverActionIds } from "./server-actions";
import { clickHydrated, e2eAppMode } from "./workspace-switching";

test("going back while a draft is being saved asks only until it is saved, then goes back", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  test.skip(e2eAppMode() === "self-hosted", "Messaging is part of the cloud service only");
  const errors = collectPageErrors(page);
  const typeId = presetId(companyId, "contact");
  const { recordId } = await createRecord(
    page,
    companyId,
    "contact",
    { firstName: "Robin" },
    { identities: [{ provider: "mail", value: "robin@example.test" }] },
  );
  await database.query(
    'INSERT INTO "ConnectedAccount" (id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","emailAddress","displayName","sentFolderIds","updatedAt") VALUES ($1,$2,$3,$4,\'mail\',\'ok\',true,\'sender@example.test\',\'Local Sender\',ARRAY[\'e2e_sent\'],NOW())',
    [randomUUID(), companyId, workspace.userId, `e2e_local_${randomUUID()}`],
  );

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await openRecordDetails(page, "Robin");
  await recordWindow(page).getByRole("link", { name: "Open page", exact: true }).click();
  const recordPage = companyUrlPattern(companyId, `/records/${typeId}/${recordId}$`);
  await expect(page).toHaveURL(recordPage);
  await expect(recordWindow(page)).toHaveCount(0);

  await clickHydrated(page.getByRole("button", { name: "Compose Email message", exact: true }));
  const composer = page
    .locator('[data-slot="popover-content"]')
    .filter({ has: page.getByPlaceholder("Subject", { exact: true }) });
  await composer.getByPlaceholder("Subject", { exact: true }).fill("Appointment");
  await composer.getByRole("textbox", { name: "Write a reply…", exact: true }).fill("Shall we meet on Monday?");
  const answerSave = await holdServerActions(
    page,
    serverActionIds("app/[locale]/(protected)/w/[workspace]/inbox/actions.ts", "saveDraftAction"),
  );
  await composer.getByRole("button", { name: "More send options", exact: true }).click();
  await page.getByRole("menuitem", { name: "Save as draft", exact: true }).click();

  await page.goBack();
  const question = page.getByRole("alertdialog", { name: "Unsaved changes", exact: true });
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(recordPage);

  answerSave();
  await expect(question).not.toBeVisible();
  await expect(page).toHaveURL(companyUrlPattern(companyId, `/records/${typeId}$`));
  const drafts = await database.query(
    'SELECT subject,"bodyText" FROM "MessagingMessage" WHERE "companyId"=$1 AND "isDraft"',
    [companyId],
  );
  expect(drafts.rows).toEqual([{ subject: "Appointment", bodyText: "Shall we meet on Monday?" }]);
  expect(errors).toEqual([]);
});
