import { createHash, randomUUID, type UUID } from "node:crypto";

import type { Page } from "@playwright/test";
import type { Client } from "pg";
import { addBrowserWorkspace, type BrowserWorkspace } from "./workspace";

import { presetId } from "../../features/records/crm-preset";
import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { moveWithKeyboard } from "./keyboard-drag";
import { uniqueWorkspaceName } from "./workspace-names";
import { activeWorkspaceOf, clickHydrated, expectCurrentWorkspace, expectHydrated } from "./workspace-switching";
import { completeSetupStepInDatabase, openQuestionsOfNewWorkspace } from "./workspace-setup";
import { openOnboardingAsNewLogin } from "./onboarding-login";
import { secondUser } from "./second-user";
import { leaveOnASlowLine } from "./slow-line";
import { switchTabAndReturn } from "./tabs";
import { appPath, appUrlPattern, publicPath, workspaceSlugOf } from "./app-paths";

cloudOnly("The guided workspace setup runs in the cloud only");

const wizard = englishMessages.OnboardingWizard;
const steps = wizard.steps;
const setup = englishMessages.WorkspaceSetup;

/**
 * Skipping the last step can end in a full load of the dashboard. Firefox then reports the fonts the onboarding page
 * was still loading as failed; the diagnostics drop that report once the dashboard document has loaded, so the
 * errors are read only after that.
 */
async function dashboardLoaded(page: Page) {
  await page.waitForLoadState("load");
}

function heading(page: Page, name: string) {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

async function openWorkspaceWithTeam(
  page: Page,
  database: Client,
  workspace: BrowserWorkspace,
  name: string,
  teamSize: string,
) {
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, name);
  // A reload before the setup exists lets the next page record the job again, which opens a finished setup step again.
  await expect
    .poll(
      async () => (await database.query('SELECT 1 FROM "WorkspaceSetup" WHERE "companyId"=$1', [companyId])).rowCount,
    )
    .toBe(1);
  await database.query('UPDATE "Company" SET "teamSize"=$1 WHERE id=$2', [teamSize, companyId]);
  await page.reload();
  await expect(heading(page, setup.questions.workWith.label)).toBeVisible();
  return companyId;
}

async function funnelEvents(database: Client, companyId: string) {
  const { rows } = await database.query<{ type: string; job: string | null }>(
    'SELECT type::text, job::text FROM "CompanyFunnelEvent" WHERE "companyId"=$1 ORDER BY "occurredAt"',
    [companyId],
  );
  return rows;
}

async function onboardingState(database: Client, companyId: string) {
  const { rows } = await database.query<{ wizard: Date | null; setup: Date | null }>(
    'SELECT "onboardingWizardCompletedAt" AS wizard,"onboardingWikiStepCompletedAt" AS setup FROM "User" WHERE "companyId"=$1',
    [companyId],
  );
  return rows;
}

async function stepEntries(page: Page) {
  return page
    .locator("#setup-question-mainSteps ol input")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
}

async function startEmpty(page: Page) {
  await clickHydrated(page.locator("#setup-start-empty"));
  const confirm = page.getByRole("alertdialog", { name: setup.empty.title });
  await expect(confirm).toContainText(setup.empty.description);
  await confirm.getByRole("button", { name: setup.empty.confirm, exact: true }).click();
}

test("a new workspace opens Mate's first question with starting empty as the quiet footer and no Back", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("First Question"));

  await expect(page.locator("#onboarding-goal-continue")).toHaveCount(0);
  await expect(page.locator("#setup-question-back")).toHaveCount(0);
  const empty = page.locator("#setup-start-empty");
  await expect(empty).toHaveText(setup.empty.action);
  const [question, emptyBox] = await Promise.all(
    [page.locator("#setup-question-workWith"), empty].map((target) => target.boundingBox()),
  );
  if (!question || !emptyBox) throw new Error("The first question and the footer must be visible");
  expect(emptyBox.y).toBeGreaterThan(question.y + question.height - 1);
  await page.screenshot({ path: testInfo.outputPath("setup-first-question.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("the Mate path asks four questions one per screen and shows a short plan before anything is built", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Mate Studio"));
  await expect.poll(() => funnelEvents(database, companyId)).toEqual([{ type: "jobSelected", job: "workspace" }]);
  const progress = page.locator("#onboarding-progress-text");

  const stepTwo = wizard.progress.replace("{current}", "2").replace("{total}", "3");
  await expect(progress).toHaveText(stepTwo);
  await expect(page.locator("#setup-question-pick-hint")).toHaveText(setup.interview.pickOne);
  await page.screenshot({ path: testInfo.outputPath("setup-question-work-with.png"), fullPage: true });
  await page.keyboard.press("1");

  await expect(heading(page, setup.questions.purpose.label)).toBeVisible();
  await expect(page.getByText(setup.questions.purpose.hint, { exact: true })).toBeVisible();
  const purpose = page.locator("#setup-question-purpose");
  await expect(purpose.getByRole("checkbox")).toHaveCount(5);
  await expect(page.locator("#setup-purpose-more")).toHaveText(setup.interview.showMore.replace("{count}", "6"));
  await clickHydrated(page.locator("#setup-question-continue"));
  await expect(page.getByText(englishMessages.Common.errors.mustNotBeBlank, { exact: true })).toBeVisible();
  await expect(heading(page, setup.questions.purpose.label)).toBeVisible();
  await clickHydrated(page.locator("#setup-purpose-deals"));
  await expect(progress).toHaveText(stepTwo);
  await clickHydrated(page.locator("#setup-question-continue"));

  await expect(heading(page, setup.questions.mainSteps.label)).toBeVisible();
  await expect.poll(() => stepEntries(page)).toEqual(setup.suggestedSteps.dealsClients);
  await page.screenshot({ path: testInfo.outputPath("setup-question-steps.png"), fullPage: true });
  await clickHydrated(page.locator("#setup-question-continue"));

  await expect(heading(page, setup.questions.pricing.label)).toBeVisible();
  await clickHydrated(page.locator("#setup-pricing-timeBased"));
  const start = page.getByRole("radiogroup", { name: setup.questions.existingData.label, exact: true });
  await expect(start.getByRole("radio")).toHaveCount(3);
  await expect(page.locator("#setup-existingData-sampleData")).toBeChecked();
  await clickHydrated(page.locator("#setup-existingData-ownList"));
  await expect(page.locator("#setup-existingData-ownList")).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("setup-question-start.png"), fullPage: true });
  await expect(page.locator("#setup-question-continue")).toHaveText(setup.interview.showPlan);
  await clickHydrated(page.locator("#setup-question-continue"));

  const drafting = heading(page, setup.plan.planningTitle);
  await expect(drafting.or(heading(page, setup.plan.failedTitle))).toBeVisible({ timeout: 30_000 });
  await expect(heading(page, setup.plan.title)).toHaveCount(0);
  const review = page.locator("#setup-plan-review");
  await expect(review).toContainText(setup.plan.rows.workWith);
  await expect(review).toContainText(setup.options.workWith.clients);
  await expect(review).toContainText("5 steps");
  await expect(review).toContainText(setup.options.pricing.timeBased);
  await expect(review).toContainText(setup.options.existingData.ownList);
  await expect(page.locator("#setup-plan-change-pipeline")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("setup-plan-summary.png"), fullPage: true });

  const { rows } = await database.query<{ workWith: string; mainSteps: number; language: string; existingData: string }>(
    `SELECT answers->'workWith'->'value'->>'value' AS "workWith",
            jsonb_array_length(answers->'mainSteps'->'value'->'items') AS "mainSteps",
            answers->'language'->'value'->>'value' AS language,
            answers->'existingData'->'value'->>'value' AS "existingData"
       FROM "WorkspaceSetup" WHERE "companyId"=$1`,
    [companyId],
  );
  expect(rows).toEqual([{ workWith: "clients", mainSteps: 5, language: "en", existingData: "ownList" }]);
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: null, setup: null }]);
  const lists = await database.query('SELECT 1 FROM "RecordTypeDefinition" WHERE "companyId"=$1', [companyId]);
  expect(lists.rowCount).toBe(0);
  expect(errors).toEqual([]);
});

test("the questions go back one screen at a time and stop at the first question", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Back Studio"));
  await clickHydrated(page.locator("#setup-workWith-customers"));
  await expect(heading(page, setup.questions.purpose.label)).toBeVisible();
  await clickHydrated(page.locator("#setup-question-back"));
  await expect(heading(page, setup.questions.workWith.label)).toBeVisible();
  await expect(page.locator("#setup-workWith-customers")).toBeChecked();
  await expect(page.locator("#setup-question-back")).toHaveCount(0);
  await expect(page.locator("#setup-start-empty")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the answers are still there and the questions go on where the owner was when the tab is opened again", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Closed Tab"));
  await clickHydrated(page.locator("#setup-workWith-clients"));
  await clickHydrated(page.locator("#setup-purpose-deals"));
  await clickHydrated(page.locator("#setup-question-continue"));
  await expect(heading(page, setup.questions.mainSteps.label)).toBeVisible();
  await expect
    .poll(async () => {
      const { rows } = await database.query<{ workWith: string | null; purpose: string[] | null; start: unknown }>(
        `SELECT answers->'workWith'->'value'->>'value' AS "workWith",
                answers->'purpose'->'value'->'values' AS purpose,
                answers->'existingData' AS start
           FROM "WorkspaceSetup" WHERE "companyId"=$1`,
        [companyId],
      );
      return rows;
    })
    .toEqual([{ workWith: "clients", purpose: ["deals"], start: null }]);

  await page.reload();

  await expect(heading(page, setup.questions.mainSteps.label)).toBeVisible();
  await clickHydrated(page.locator("#setup-question-back"));
  await expect(page.locator("#setup-purpose-deals")).toBeChecked();
  await clickHydrated(page.locator("#setup-question-back"));
  await expect(page.locator("#setup-workWith-clients")).toBeChecked();
  expect(errors).toEqual([]);
});

test("a part of the setup that failed is built again from the dashboard", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Try Again"), "solo");
  await completeSetupStepInDatabase(page);
  const now = new Date().toISOString();
  const phases = Object.fromEntries(
    ["knowledgeBase", "dataModel", "views", "records", "dashboard"].map((key) => [
      key,
      {
        status: key === "knowledgeBase" ? "failed" : "completed",
        error: key === "knowledgeBase" ? "generation" : null,
        attempts: 1,
        retryFrom: 0,
        claimedAt: now,
        startedAt: now,
        finishedAt: now,
      },
    ]),
  );
  await database.query(
    'UPDATE "WorkspaceSetup" SET status=\'completed\', phases=$2::jsonb, "confirmedAt"=NOW(), "finishedAt"=NOW() WHERE "companyId"=$1',
    [companyId, JSON.stringify(phases)],
  );
  await page.reload();
  await clickHydrated(page.locator("#onboarding-channel-skip"));
  await expect(page).toHaveURL(appUrlPattern(await workspaceSlugOf(database, companyId), "/dashboard$"));
  await dashboardLoaded(page);

  const notice = page.locator('[data-unfinished-setup="failed"]');
  await expect(notice).toContainText(setup.build.failedTitle);
  const failedPart = notice.locator('[data-phase="knowledgeBase"]');
  await expect(failedPart).toContainText(setup.build.phases.knowledgeBase);
  await expect(failedPart).toContainText(setup.failures.generation);
  await page.screenshot({ path: testInfo.outputPath("setup-unfinished-notice.png"), fullPage: true });
  await clickHydrated(failedPart.getByRole("button"));

  await expect
    .poll(async () => {
      const { rows } = await database.query<{ retryFrom: number }>(
        `SELECT (phases->'knowledgeBase'->>'retryFrom')::int AS "retryFrom" FROM "WorkspaceSetup" WHERE "companyId"=$1`,
        [companyId],
      );
      return rows;
    })
    .toEqual([{ retryFrom: 1 }]);
  expect(errors).toEqual([]);
});

test("the suggested steps reorder by dragging and by keyboard", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Drag Studio"));
  await clickHydrated(page.locator("#setup-workWith-clients"));
  await clickHydrated(page.locator("#setup-purpose-deals"));
  await clickHydrated(page.locator("#setup-question-continue"));
  await expect.poll(() => stepEntries(page)).toEqual(setup.suggestedSteps.dealsClients);

  const stepsList = page.locator("#setup-question-mainSteps");
  const handles = stepsList.getByRole("button", { name: /^Drag to reorder/ });
  const from = await handles.nth(1).boundingBox();
  const to = await handles.nth(0).boundingBox();
  if (!from || !to) throw new Error("The drag handles have no position.");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1)
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + ((to.y - from.y - 6) * step) / 10);
  await page.mouse.up();
  const [first, second, ...rest] = setup.suggestedSteps.dealsClients;
  await expect.poll(() => stepEntries(page)).toEqual([second, first, ...rest]);

  await moveWithKeyboard(page, handles.nth(0), "ArrowDown");
  await expect.poll(() => stepEntries(page)).toEqual([first, second, ...rest]);
  expect(errors).toEqual([]);
});

test("a retried Knowledge Base that finishes after the rest of the build shows as done without a reload", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Retried Base"));
  const now = new Date().toISOString();
  const phase = (status: string, attempts: number) => ({
    status,
    error: null,
    attempts,
    retryFrom: status === "pending" ? attempts : 0,
    claimedAt: status === "pending" ? now : null,
    startedAt: status === "pending" ? null : now,
    finishedAt: status === "pending" ? null : now,
  });
  const completed = phase("completed", 1);
  const phases = (knowledgeBase: ReturnType<typeof phase>) =>
    JSON.stringify({ knowledgeBase, dataModel: completed, views: completed, records: completed, dashboard: completed });
  await expect
    .poll(
      async () =>
        (await database.query('SELECT 1 FROM "WorkspaceSetup" WHERE "companyId"=$1', [companyId])).rowCount,
    )
    .toBe(1);
  const built = await database.query(
    'UPDATE "WorkspaceSetup" SET status=\'completed\', phases=$2::jsonb, "confirmedAt"=NOW(), "finishedAt"=NOW() WHERE "companyId"=$1',
    [companyId, phases(phase("pending", 1))],
  );
  expect(built.rowCount).toBe(1);
  await page.reload();

  const build = page.locator("#setup-build");
  const knowledgeBase = build.locator('[data-phase="knowledgeBase"]');
  await expect(knowledgeBase).toHaveAttribute("data-state", "waiting");
  await expect(build).toContainText(setup.build.keepsRunning);
  await expect(build).not.toContainText(setup.build.completedBody);

  await database.query('UPDATE "WorkspaceSetup" SET phases=$2::jsonb WHERE "companyId"=$1', [
    companyId,
    phases(phase("completed", 2)),
  ]);
  await expect(knowledgeBase).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  await expect(build).toContainText(setup.build.completedBody);
  expect(errors).toEqual([]);
});

test("after the build a team is asked to invite, then to connect the inbox, and lands in the workspace", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Built Team"));
  await database.query('UPDATE "Company" SET "teamSize"=$1 WHERE id=$2', ["small", companyId]);
  await expect
    .poll(async () => (await funnelEvents(database, companyId)).some((event) => event.type === "jobSelected"))
    .toBe(true);
  await completeSetupStepInDatabase(page);
  await page.reload();

  await expect(heading(page, steps.invite.title)).toBeVisible();
  await expect(page.locator("#onboarding-back")).toHaveCount(0);
  await clickHydrated(page.locator("#onboarding-next"));
  await expect(heading(page, steps.channel.title)).toBeVisible();
  await clickHydrated(page.locator("#onboarding-channel-skip"));
  await expect(page).toHaveURL(appUrlPattern(await workspaceSlugOf(database, companyId), "/dashboard$"));
  await dashboardLoaded(page);
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: expect.any(Date), setup: expect.any(Date) }]);
  expect(errors).toEqual([]);
});

function buildPhases(dataModel: string) {
  return JSON.stringify(
    Object.fromEntries(
      ["knowledgeBase", "dataModel", "views", "records", "dashboard"].map((key) => {
        const status = key === "dataModel" ? dataModel : "completed";
        const now = new Date().toISOString();
        return [
          key,
          { status, error: null, attempts: 1, retryFrom: 0, claimedAt: now, startedAt: now, finishedAt: null },
        ];
      }),
    ),
  );
}

async function finishBuildingLists(database: Client, companyId: string) {
  await database.query('UPDATE "WorkspaceSetup" SET phases=$2::jsonb WHERE "companyId"=$1', [
    companyId,
    buildPhases("completed"),
  ]);
}

async function openLastStepWithOwnList(page: Page, database: Client, companyId: string) {
  await completeSetupStepInDatabase(page);
  await database.query(
    `UPDATE "WorkspaceSetup" SET status='building', "confirmedAt"=NOW(), phases=$2::jsonb,
       answers=jsonb_set(answers,'{existingData}','{"source":"user","confidence":1,"value":{"format":"singleChoice","value":"ownList"}}')
     WHERE "companyId"=$1`,
    [companyId, buildPhases("running")],
  );
  await page.reload();
  await expect(heading(page, steps.channel.title)).toBeVisible();
}

test("an owner who starts with an own list lands in the import of the contacts once the lists are there", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Own List"), "solo");
  await openLastStepWithOwnList(page, database, companyId);
  await clickHydrated(page.locator("#onboarding-channel-skip"));

  await expect(heading(page, steps.finish.title)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("setup-own-list-waiting.png"), fullPage: true });
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: null, setup: expect.any(Date) }]);

  await finishBuildingLists(database, companyId);
  const contacts = presetId(companyId, "contact");
  await expect(page).toHaveURL(
    appUrlPattern(await workspaceSlugOf(database, companyId), `/records/${contacts}(?:\\?.*)?$`),
    { timeout: 30_000 },
  );
  await expect(page.getByRole("dialog").locator('input[type="file"]')).toBeAttached();
  await page.screenshot({ path: testInfo.outputPath("setup-own-list-import.png"), fullPage: true });
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: expect.any(Date), setup: expect.any(Date) }]);
  expect(errors).toEqual([]);
});

test("an owner who connects an AI assistant first gets from there into the import of the own list", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Agent List"), "solo");
  await openLastStepWithOwnList(page, database, companyId);
  await clickHydrated(page.locator("#onboarding-connect-agent"));
  await expect(page).toHaveURL(/\/en\/connect-agent$/);
  const openApp = page.locator("[data-connect-agent-app]");
  await expect(openApp).toHaveAttribute("href", "/en/dashboard");
  await expectHydrated(openApp);

  await finishBuildingLists(database, companyId);
  await switchTabAndReturn(page);
  await expect(openApp).toHaveAttribute("href", /\/records\/[\w-]+\?import=true$/);
  await clickHydrated(openApp);

  const contacts = presetId(companyId, "contact");
  await expect(page).toHaveURL(
    appUrlPattern(await workspaceSlugOf(database, companyId), `/records/${contacts}(?:\\?.*)?$`),
  );
  await expect(page.getByRole("dialog").locator('input[type="file"]')).toBeAttached();
  expect(errors).toEqual([]);
});

test("starting empty as a solo owner skips the invitations and finishes after the inbox step", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Empty Studio"), "solo");
  await startEmpty(page);
  await page.screenshot({ path: testInfo.outputPath("setup-empty-channel.png"), fullPage: true });

  await expect(heading(page, steps.channel.title)).toBeVisible();
  await expect(heading(page, steps.invite.title)).toHaveCount(0);
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: null, setup: expect.any(Date) }]);
  await page.reload();
  await expect(heading(page, steps.channel.title)).toBeVisible();
  await expect(page.locator("#onboarding-channel-continue")).toHaveText(wizard.finish);
  await clickHydrated(page.locator("#onboarding-channel-skip"));

  await expect(page).toHaveURL(appUrlPattern(await workspaceSlugOf(database, companyId), "/dashboard$"));
  await expect(page.getByRole("button", { name: "New list" }).first()).toBeVisible();
  const lists = await database.query('SELECT 1 FROM "RecordTypeDefinition" WHERE "companyId"=$1', [companyId]);
  expect(lists.rowCount).toBe(0);
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: expect.any(Date), setup: expect.any(Date) }]);
  const events = await funnelEvents(database, companyId);
  expect(events.filter((event) => event.type !== "channelSkipped")).toEqual([{ type: "jobSelected", job: "workspace" }]);
  expect(errors).toEqual([]);
});

test("someone who works with Claude or ChatGPT goes from the last step straight to connecting it", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Agent Studio"), "solo");
  await startEmpty(page);
  await expect(heading(page, steps.channel.title)).toBeVisible();
  const connect = page.locator("#onboarding-connect-agent");
  await expect(connect).toHaveText("Connect it now");
  await page.screenshot({ path: testInfo.outputPath("setup-channel-agent-line.png"), fullPage: true });
  await clickHydrated(connect);

  await expect(page).toHaveURL(/\/en\/connect-agent$/);
  await dashboardLoaded(page);
  await expect(page.locator("[data-connect-agent]")).toContainText(englishMessages.AgentStart.connect.title);
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: expect.any(Date), setup: expect.any(Date) }]);
  expect((await funnelEvents(database, companyId)).map((event) => event.type)).toContain("channelSkipped");
  expect(errors).toEqual([]);
});

test("starting empty as a team shows the invitations first", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Empty Team"), "medium");
  await startEmpty(page);

  await expect(heading(page, steps.invite.title)).toBeVisible();
  await page.reload();
  await expect(heading(page, steps.invite.title)).toBeVisible();
  await clickHydrated(page.locator("#onboarding-next"));
  await expect(heading(page, steps.channel.title)).toBeVisible();
  await clickHydrated(page.locator("#onboarding-channel-skip"));
  await expect(page).toHaveURL(appUrlPattern(await workspaceSlugOf(database, companyId), "/dashboard$"));
  await dashboardLoaded(page);
  expect(errors).toEqual([]);
});

test("after the last step on a slow line the setup stays until the workspace is there", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openWorkspaceWithTeam(page, database, workspace, uniqueWorkspaceName("Slow Line"), "solo");
  await startEmpty(page);
  await expect(heading(page, steps.channel.title)).toBeVisible();
  const expectOldPageStayed = await leaveOnASlowLine(page, {
    file: "app/[locale]/(protected)/onboarding/wizard/actions.ts",
    name: "completeOnboardingWizardAction",
  });
  await clickHydrated(page.locator("#onboarding-channel-skip"));
  await expect(page).toHaveURL(appUrlPattern(await workspaceSlugOf(database, companyId), "/dashboard$"));
  await expectOldPageStayed();
  await dashboardLoaded(page);
  expect(errors).toEqual([]);
});

test("an owner who signed up to follow up gets the same questions and keeps that reason", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const companyId = await openQuestionsOfNewWorkspace(page, database, workspace, uniqueWorkspaceName("Follow Studio"));
  await expect.poll(() => funnelEvents(database, companyId)).toEqual([{ type: "jobSelected", job: "workspace" }]);
  await database.query('DELETE FROM "CompanyFunnelEvent" WHERE "companyId"=$1', [companyId]);
  await database.query(
    'INSERT INTO "CompanySignupSource" (id,"companyId",job,"landingPath","capturedAt") VALUES ($1,$2,\'followup\',\'/en/for/consultants\',NOW())',
    [randomUUID(), companyId],
  );
  await page.reload();

  await expect(heading(page, setup.questions.workWith.label)).toBeVisible();
  await expect.poll(() => funnelEvents(database, companyId)).toEqual([{ type: "jobSelected", job: "followup" }]);
  await clickHydrated(page.locator("#setup-workWith-clients"));
  await expect(heading(page, setup.questions.purpose.label)).toBeVisible();
  expect(await onboardingState(database, companyId)).toEqual([{ wizard: null, setup: null }]);
  expect(errors).toEqual([]);
});

test("an invited teammate whose profile is done skips every owner step and lands in the workspace", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  const roleId = randomUUID();
  await database.query('INSERT INTO "UserRole" (id,"companyId",name,"updatedAt") VALUES ($1,$2,$3,NOW())', [
    roleId,
    workspace.companyId,
    "Invited member",
  ]);
  const member = await secondUser(browser, database, workspace.companyId, testInfo, roleId);
  try {
    await database.query('UPDATE "User" SET "onboardingWizardCompletedAt"=NULL WHERE id=$1', [member.userId]);
    await member.page.goto(appPath(workspace.slug, "/dashboard"));
    await expect(member.page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"), { timeout: 30_000 });
    await expect(member.page.locator("#setup-start-empty")).toHaveCount(0);
    await expect(member.page.locator("#onboarding-progress-text")).toHaveCount(0);
    expect(member.errors).toEqual([]);
  } finally {
    await member.close();
  }
});

test("a password sign-up confirms the e-mail first with the 6-digit code, and the page moves on once it is entered", async ({
  browser,
  database,
}, testInfo) => {
  const login = await openOnboardingAsNewLogin(browser, database, { emailVerified: false, name: "Confirm Me" });
  const { page } = login;
  const card = page.locator("#onboarding-confirm-email");
  const code = page.locator("#onboarding-confirm-email-code");
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { level: 1, name: wizard.confirmEmail.title, exact: true })).toBeVisible();
  await expect(card).toContainText(login.email);
  await expect(code).toHaveAttribute("autocomplete", "one-time-code");
  await expect(code).toHaveAttribute("inputmode", "numeric");
  await expect(page.locator("#onboarding-confirm-email-resend")).toBeDisabled();
  await expect(page.locator("#onboarding-confirm-email-sign-out")).toBeVisible();
  await expect(page.locator("#firstName")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("confirm-email.png"), fullPage: true });

  await database.query(
    'INSERT INTO "AuthVerification" (id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES ($1,$2,$3,NOW()+interval \'10 minutes\',NOW(),NOW())',
    [randomUUID(), `email-verification-otp-${login.email}`, `${createHash("sha256").update("246810").digest("base64url")}:0`],
  );
  await expectHydrated(code);
  await code.fill("246810");
  await expect(page.locator("#firstName")).toBeVisible({ timeout: 30_000 });
  await expect(heading(page, steps.profile.title)).toBeVisible();
  await expect(card).toHaveCount(0);
  const { rows } = await database.query<{ emailVerified: boolean }>(
    'SELECT "emailVerified" FROM "AuthUser" WHERE id=$1',
    [login.authUserId],
  );
  expect(rows).toEqual([{ emailVerified: true }]);
  await login.context.close();
});

test("the setup after a sign-up goes on in its own workspace, also after another workspace was opened", async ({
  browser,
  database,
}) => {
  const login = await openOnboardingAsNewLogin(browser, database, { emailVerified: true, name: "Second Tab" });
  const { page } = login;
  const errors = collectPageErrors(page);
  await expectHydrated(page.locator("#firstName"));
  await page.locator("#firstName").fill("Ada");
  await page.locator("#lastName").fill("Owner");
  await page.locator("#onboarding-team-size-small").click();
  await page.locator("#agreeToTerms").click();
  await clickHydrated(page.locator("#onboarding-profile-continue"));
  await expect(heading(page, setup.questions.workWith.label)).toBeVisible({ timeout: 30_000 });
  const { rows } = await database.query<{ companyId: UUID; userId: UUID; slug: string }>(
    'SELECT c.id AS "companyId",u.id AS "userId",c.slug FROM "Company" c JOIN "User" u ON u."companyId"=c.id WHERE c."createdByAuthUserId"=$1',
    [login.authUserId],
  );
  const own = { ...rows[0], authUserId: login.authUserId };
  await expect
    .poll(
      async () =>
        (await database.query('SELECT 1 FROM "WorkspaceSetup" WHERE "companyId"=$1', [own.companyId])).rowCount,
    )
    .toBe(1);

  const second = await addBrowserWorkspace(database, own, "Opened later");
  const otherTab = await login.context.newPage();
  await otherTab.goto(appPath(second.slug, "/dashboard"));
  await expectCurrentWorkspace(otherTab, "Opened later");
  await expect.poll(() => activeWorkspaceOf(database, own)).toEqual({ lastUsed: second.companyId });

  await startEmpty(page);
  await expect
    .poll(async () => ({
      own: await onboardingState(database, own.companyId),
      openedLast: await onboardingState(database, second.companyId),
    }))
    .toEqual({
      own: [{ wizard: null, setup: expect.any(Date) }],
      openedLast: [{ wizard: expect.any(Date), setup: null }],
    });
  await expect(heading(page, steps.invite.title)).toBeVisible();
  await expect(page).toHaveURL(appUrlPattern(own.slug, "/onboarding/wizard$"));

  await database.query('UPDATE "AuthUser" SET "companyId"=$2 WHERE id=$1', [own.authUserId, own.companyId]);
  await page.goto(publicPath("/onboarding/wizard?step=invite"));
  await expect(page).toHaveURL(appUrlPattern(own.slug, "/onboarding/wizard\\?step=invite$"));

  await otherTab.goto(appPath(second.slug, "/dashboard"));
  await expect.poll(() => activeWorkspaceOf(database, own)).toEqual({ lastUsed: second.companyId });
  await page.bringToFront();
  await clickHydrated(page.locator("#onboarding-next"));
  await expect(heading(page, steps.channel.title)).toBeVisible();
  await clickHydrated(page.locator("#onboarding-channel-skip"));
  await expect(page).toHaveURL(appUrlPattern(own.slug, "/dashboard$"));
  expect(await onboardingState(database, own.companyId)).toEqual([
    { wizard: expect.any(Date), setup: expect.any(Date) },
  ]);
  expect(errors).toEqual([]);
  await login.context.close();
});

test("the profile asks the team size and, optionally, how the owner found us, with the language taken from the browser", async ({
  browser,
  database,
}, testInfo) => {
  const login = await openOnboardingAsNewLogin(browser, database, { emailVerified: true, name: "Profile Owner" });
  const { page } = login;
  await expectHydrated(page.locator("#firstName"));
  await expect(heading(page, steps.profile.title)).toBeVisible();
  await expect(page.locator("#displayLanguage")).toHaveCount(0);
  await expect(page.getByText(wizard.profile.languageFromBrowser.replace("{language}", "English"))).toBeVisible();
  await clickHydrated(page.locator("#onboarding-language-change"));
  await expect(page.locator("#displayLanguage")).toBeVisible();

  await page.locator("#firstName").fill("Ada");
  await page.locator("#lastName").fill("Owner");
  await page.locator("#workspaceName").fill(uniqueWorkspaceName("Profile Studio"));
  await page.locator("#onboarding-team-size-small").click();
  await clickHydrated(page.locator("#onboarding-source"));
  await page.getByRole("option", { name: wizard.source.choices.recommendation, exact: true }).click();
  await page.locator("#agreeToTerms").click();
  await page.screenshot({ path: testInfo.outputPath("profile-step.png"), fullPage: true });
  await clickHydrated(page.locator("#onboarding-profile-continue"));

  await expect(heading(page, setup.questions.workWith.label)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#setup-start-empty")).toBeVisible();
  const { rows } = await database.query<{ teamSize: string | null; choice: string | null }>(
    'SELECT "teamSize", "discoveryChoice" AS choice FROM "Company" WHERE "createdByAuthUserId"=$1',
    [login.authUserId],
  );
  expect(rows).toEqual([{ teamSize: "small", choice: "recommendation" }]);
  await login.context.close();
});
