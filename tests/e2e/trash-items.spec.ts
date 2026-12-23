import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { pagePath } from "./app-paths";
import { test, expect, collectPageErrors } from "./fixtures";
import { runNamedRowAction } from "./record-rows";
import { e2eAppMode } from "./workspace-switching";

test("moves a routine to Trash, stops listing it and restores it from Trash", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  test.skip(e2eAppMode() === "self-hosted", "Routines are cloud-only");
  const errors = collectPageErrors(page);
  await database.query(
    `INSERT INTO "Routine" (id, "companyId", "ownerUserId", name, prompt, enabled, "triggerKind", "cronExpression", timezone, "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'Weekly digest', 'Summarize', false, 'schedule', '0 9 * * 1', 'Europe/Berlin', NOW())`,
    [companyId, workspace.userId],
  );
  await page.goto(pagePath(page, "/routines"));
  const row = page.getByRole("row").filter({ hasText: "Weekly digest" });
  const confirmation = page.getByRole("alertdialog");
  await expect(async () => {
    await runNamedRowAction(page, row, "Weekly digest", englishMessages.Common.actions.delete);
    await expect(confirmation).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(confirmation).toContainText('Are you sure you want to delete "Weekly digest"?');
  await expect(confirmation).toContainText("It moves to Trash, where you can restore it for 30 days.");
  await confirmation.getByRole("button", { name: englishMessages.Common.actions.delete, exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: englishMessages.Trash.movedToTrash }),
  ).toBeVisible();

  await page.goto(pagePath(page, "/trash"));
  const trashed = page.getByRole("row").filter({ hasText: "Weekly digest" });
  await expect(trashed).toContainText(englishMessages.Trash.kinds.routine);
  await runNamedRowAction(page, trashed, "Weekly digest", englishMessages.Trash.restore);
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "1 item restored" })).toBeVisible();
  await expect(trashed).toHaveCount(0);

  await page.goto(pagePath(page, "/routines"));
  await expect(page.getByRole("row").filter({ hasText: "Weekly digest" })).toBeVisible();
  await page.getByRole("button", { name: "Weekly digest", exact: true }).click();
  const routineModal = page.getByRole("dialog", { name: "Edit automation", exact: true });
  await routineModal.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirmation).toContainText("It moves to Trash, where you can restore it for 30 days.");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(errors).toEqual([]);
});

test("undoes a Knowledge Base page delete from the toast", async ({ page, database, companyId }) => {
  const errors = collectPageErrors(page);
  const created = await database.query(
    `INSERT INTO "WikiPage" (id, "companyId", title, markdown, "updatedAt") VALUES (gen_random_uuid(), $1, 'Refund policy', 'Refunds take five days.', NOW()) RETURNING id`,
    [companyId],
  );
  const pageId = created.rows[0].id as string;
  await page.goto(pagePath(page, `/wiki?page=${pageId}`));
  await expect(page.getByText("Refunds take five days.").first()).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: englishMessages.Common.actions.moreActions, exact: true })
    .click();
  await page.getByRole("menuitem", { name: englishMessages.Wiki.delete, exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText('Are you sure you want to delete "Refund policy"?');
  await expect(confirmation).toContainText("It moves to Trash, where you can restore it for 30 days.");
  await confirmation.getByRole("button", { name: englishMessages.Common.actions.delete, exact: true }).click();
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: englishMessages.Trash.movedToTrash });
  await expect(toast).toBeVisible();
  await expect
    .poll(
      async () => (await database.query('SELECT "deletedAt" FROM "WikiPage" WHERE id=$1', [pageId])).rows[0].deletedAt,
    )
    .not.toBeNull();
  await toast.getByRole("button", { name: englishMessages.Trash.undo, exact: true }).click();
  await expect
    .poll(
      async () => (await database.query('SELECT "deletedAt" FROM "WikiPage" WHERE id=$1', [pageId])).rows[0].deletedAt,
    )
    .toBeNull();
  await expect(page.getByText("Refunds take five days.").first()).toBeVisible();
  expect(errors).toEqual([]);
});
