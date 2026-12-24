import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import type { BrowserWorkspace } from "./workspace";
import { Client } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { expect } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { insertStarterModel } from "./workspace";
import { clickHydrated, e2eAppMode, expectCurrentWorkspace } from "./workspace-switching";
import { anyWorkspaceUrlPattern, appPath, pagePath, slugFromUrl, slugInUrl } from "./app-paths";

export const ONBOARDING_WIZARD_URL = /\/en(?:\/w\/[a-z0-9-]+)?\/onboarding\/wizard$/;

export async function createWorkspaceFromSettings(page: Page, name: string) {
  await page.goto(pagePath(page, "/settings/workspaces"));
  await clickHydrated(page.getByRole("button", { name: "New workspace", exact: true }));
  const dialog = page.getByRole("dialog", { name: "New workspace" });
  await dialog.locator("#create-workspace-name").fill(name);
  if (e2eAppMode() === "cloud") await dialog.locator("#create-workspace-terms").click();
  const create = dialog.getByRole("button", { name: "Create workspace", exact: true });
  if (e2eAppMode() !== "cloud") {
    // A wizard with nothing to ask leaves within about half a second, so wait for the navigation, not a URL poll.
    const wizard = page.waitForURL(ONBOARDING_WIZARD_URL, { waitUntil: "commit" });
    await create.click();
    await wizard;
    return slugInUrl(page.url());
  }
  await create.click();
  await expect(page).toHaveURL(anyWorkspaceUrlPattern("/subscription-expired$"));
  await expect(page.getByRole("heading", { level: 1, name: `Choose a plan for ${name}`, exact: true })).toBeVisible();
  return slugFromUrl(page.url());
}

export async function choosePlan(page: Page, plan: string) {
  const picker = page.locator("#settings-billing-plan-picker");
  const name = englishMessages.Subscription.picker.choose.replace("{plan}", plan);
  await clickHydrated(picker.getByRole("button", { name, exact: true }));
}

// The setup step builds the workspace with live AI, so browser tests record it as done and give the workspace the starter lists.
export async function completeSetupStepInDatabase(page: Page) {
  const cookie = (await page.context().cookies()).find((candidate) => candidate.name === "app.session_token");
  if (!cookie) throw new Error("The browser has no session to complete the setup step for");
  const signed = decodeURIComponent(cookie.value);
  const token = signed.slice(0, signed.lastIndexOf("."));
  const client = new Client({ connectionString: localE2eEnvironment().databaseUrl });
  await client.connect();
  try {
    // Saving the choice of the job opens the step again; the page starts the setup only once that is done.
    await expect
      .poll(
        async () =>
          (
            await client.query(
              'SELECT 1 FROM "WorkspaceSetup" w WHERE w."companyId"=COALESCE((SELECT id FROM "Company" WHERE slug=$2),(SELECT a."companyId" FROM "AuthSession" s JOIN "AuthUser" a ON a.id=s."userId" WHERE s.token=$1))',
              [token, slugInUrl(page.url())],
            )
          ).rowCount,
      )
      .toBe(1);
    const updated = await client.query<{ id: string; companyId: string }>(
      'UPDATE "User" u SET "onboardingWikiStepCompletedAt"=NOW() FROM "AuthSession" s JOIN "AuthUser" a ON a.id=s."userId" WHERE s.token=$1 AND u."companyId"=COALESCE((SELECT id FROM "Company" WHERE slug=$2),a."companyId") AND u.email=a.email AND u."leftAt" IS NULL RETURNING u.id, u."companyId"',
      [token, slugInUrl(page.url())],
    );
    expect(updated.rowCount).toBe(1);
    const [member] = updated.rows;
    const lists = await client.query('SELECT 1 FROM "RecordTypeDefinition" WHERE "companyId"=$1 LIMIT 1', [
      member.companyId,
    ]);
    if (lists.rowCount === 0) await insertStarterModel(client, member.companyId, member.id);
  } finally {
    await client.end();
  }
}

// A legacy workspace another administrator set up leaves the login its trial, so the new workspace opens its wizard.
export async function openQuestionsOfNewWorkspace(
  page: Page,
  database: Client,
  workspace: BrowserWorkspace,
  name: string,
) {
  const companyId = await openWizardOfNewWorkspace(page, database, workspace, name);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: englishMessages.WorkspaceSetup.questions.workWith.label,
      exact: true,
    }),
  ).toBeVisible();
  return companyId;
}

export async function openWizardOfNewWorkspace(
  page: Page,
  database: Client,
  workspace: BrowserWorkspace,
  name: string,
) {
  await database.query('UPDATE "Company" SET "createdByAuthUserId"=NULL WHERE id=$1', [workspace.companyId]);
  await database.query(
    'INSERT INTO "User" (id,"companyId","roleId",email,"firstName","lastName",status,"agreeToTerms","onboardingWizardCompletedAt","createdAt","updatedAt") SELECT $1,"companyId","roleId",$2,\'Clara\',\'Founder\',\'active\',true,NOW(),"createdAt" - interval \'1 day\',NOW() FROM "User" WHERE id=$3',
    [randomUUID(), `clara-${randomUUID()}@example.test`, workspace.userId],
  );
  await page.goto(appPath(workspace.slug, "/settings/workspaces"));
  await clickHydrated(page.getByRole("button", { name: "New workspace", exact: true }));
  const dialog = page.getByRole("dialog", { name: "New workspace" });
  await dialog.locator("#create-workspace-name").fill(name);
  await dialog.locator("#create-workspace-terms").click();
  await dialog.getByRole("button", { name: "Create workspace", exact: true }).click();
  await expect(page).toHaveURL(ONBOARDING_WIZARD_URL);
  const { rows } = await database.query<{ id: string }>('SELECT id FROM "Company" WHERE name=$1', [name]);
  return rows[0].id;
}

// The wizard may already have left for the dashboard, so this ends on that dashboard with the new workspace active.
export async function finishOnboarding(page: Page, workspaceName: string) {
  const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });
  const steps = englishMessages.OnboardingWizard.steps;
  const invite = heading(steps.invite.title);
  const channel = heading(steps.channel.title);
  const question = heading(englishMessages.WorkspaceSetup.questions.workWith.label);
  const dashboard = anyWorkspaceUrlPattern("/dashboard$");
  await expect(page).toHaveURL((url) => ONBOARDING_WIZARD_URL.test(url.href) || dashboard.test(url.href));
  await expect(async () => {
    if (dashboard.test(page.url())) return;
    await expect(question.or(invite).or(channel).or(heading(steps.finish.title))).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  if (await question.isVisible()) {
    await completeSetupStepInDatabase(page);
    await page.reload();
  }
  await expect(async () => {
    if (await invite.isVisible()) await clickHydrated(page.locator("#onboarding-next"));
    if (await channel.isVisible()) await clickHydrated(page.locator("#onboarding-channel-skip"));
    await expect(page).toHaveURL(dashboard, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expectCurrentWorkspace(page, workspaceName);
  return slugFromUrl(page.url());
}

export async function createApiKeyInSettings(page: Page, workspaceName: string, name: string) {
  await page.goto(pagePath(page, "/settings/api-keys"));
  await expect(page.getByText(`These keys only access the ${workspaceName} workspace.`).first()).toBeVisible();
  await clickHydrated(page.locator("#settings-api-keys-generate"));
  const dialog = page.getByRole("dialog");
  await dialog.locator("#api-key-option-standard").click();
  await dialog.locator("#api-key-name").fill(name);
  await dialog.locator("#api-key-save").click();
  await expect(dialog.getByText(englishMessages.ApiKeyModal.keyCreated, { exact: true })).toBeVisible();
  const key = (await dialog.locator("pre code").textContent())?.trim() ?? "";
  expect(key.length).toBeGreaterThan(20);
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  return key;
}
