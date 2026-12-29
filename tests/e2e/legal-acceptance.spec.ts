import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import type { Client as Database } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { currentLegalDocumentVersions } from "../../constants/legal-documents";
import { DAY_MS } from "../../core/utils/date";
import { appPath, appUrlPattern, publicPath } from "./app-paths";
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { openSidebar } from "./sidebar";
import { addBrowserWorkspace } from "./workspace";
import { activeWorkspaceOf, clickHydrated, expectCurrentWorkspace } from "./workspace-switching";

cloudOnly("Changed terms are accepted in the cloud only");

const texts = englishMessages.LegalUpdateView;

async function announceChangedTerms(database: Database, workspace: { companyId: string; userId: string }) {
  await database.query(
    'INSERT INTO "EventLog" ("companyId",id,"subjectKind","subjectId","actorId",kind,payload,"deliveredAt") VALUES ($1,$2,\'user\',$3,$3,\'legal.notice_sent\',$4,NOW())',
    [
      workspace.companyId,
      randomUUID(),
      workspace.userId,
      JSON.stringify({
        versions: currentLegalDocumentVersions(),
        changedDocuments: ["terms", "dpa"],
        recipientEmail: "administrator@example.com",
        effectiveAt: new Date(Date.now() + 14 * DAY_MS).toISOString(),
      }),
    ],
  );
}

async function acceptances(database: Database, companyId: string) {
  const { rows } = await database.query<{ subjectId: string }>(
    'SELECT "subjectId" FROM "EventLog" WHERE "companyId"=$1 AND kind=\'legal.documents_accepted\'',
    [companyId],
  );
  return rows.map((row) => row.subjectId);
}

async function openFromSidebar(page: Page) {
  await openSidebar(page);
  await page.getByRole("link", { name: new RegExp(`^${englishMessages.LegalUpdateAlert.contractTitle}`) }).click();
  await expect(page.getByRole("heading", { name: texts.title, exact: true })).toBeVisible();
}

test("the acceptance counts for the workspace the page names, also after another workspace was opened", async ({
  context,
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  await announceChangedTerms(database, workspace);
  await announceChangedTerms(database, second);

  await page.goto(appPath(workspace.slug, "/dashboard"));
  await openFromSidebar(page);

  const otherTab = await context.newPage();
  await otherTab.goto(appPath(second.slug, "/dashboard"));
  await expectCurrentWorkspace(otherTab, "Bergmann Steuern");
  await expect.poll(() => activeWorkspaceOf(database, workspace)).toEqual({ lastUsed: second.companyId });

  await clickHydrated(page.locator("#legal-acceptance"));
  await page.screenshot({ path: testInfo.outputPath("legal-acceptance.png"), fullPage: true });
  await page.getByRole("button", { name: texts.accept, exact: true }).click();

  await expect
    .poll(async () => ({
      named: await acceptances(database, workspace.companyId),
      openedLast: await acceptances(database, second.companyId),
    }))
    .toEqual({ named: [workspace.companyId], openedLast: [] });
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Browser workspace");
  expect(errors).toEqual([]);
});

test("the page names its workspace, and the address without one leads to the workspace used last", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  await announceChangedTerms(database, workspace);
  await announceChangedTerms(database, second);

  await page.goto(appPath(workspace.slug, "/legal-update"));
  await expect(page.getByText(texts.workspace.replace("{workspace}", "Browser workspace"), { exact: true })).toBeVisible();

  await page.goto(appPath(second.slug, "/dashboard"));
  await expect.poll(() => activeWorkspaceOf(database, workspace)).toEqual({ lastUsed: second.companyId });
  await page.goto(publicPath("/legal-update"));
  await expect(page).toHaveURL(appUrlPattern(second.slug, "/legal-update$"));
  await expect(page.getByText(texts.workspace.replace("{workspace}", "Bergmann Steuern"), { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
