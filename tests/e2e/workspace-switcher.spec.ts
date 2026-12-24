import { recordItem } from "./record-rows";
import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { postOk } from "./api";
import { appPath, appUrlPattern } from "./app-paths";
import { expectNotFoundDocuments } from "./browser-diagnostics";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { openSidebar } from "./sidebar";
import { invokesServerAction, serverActionIds } from "./server-actions";
import { holdLateScripts, leaveOnASlowLine } from "./slow-line";
import { addBrowserWorkspace } from "./workspace";
import {
  activeWorkspaceOf,
  clickHydrated,
  e2eAppMode,
  expectCurrentWorkspace,
  openWorkspaceSwitcher,
  switcherWorkspaces,
} from "./workspace-switching";

test.skip(e2eAppMode() === "demo", "Demo mode signs every visitor in as the shared demo account");

async function createOrganization(page: Page, companyId: string, name: string) {
  const model = await postOk(page, "/api/v1/model/read", {});
  await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId: presetId(companyId, "organization"),
      fields: [{ fieldId: presetId(companyId, "organization.name"), value: { kind: "text", value: name } }],
    },
  });
}

test("the switcher lists the login's workspaces and a switch shows only the chosen workspace's records", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  expectNotFoundDocuments(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  await createOrganization(page, workspace.companyId, "Hansen Logistik");
  const firstList = appPath(workspace.slug, `/records/${presetId(workspace.companyId, "organization")}`);
  const secondList = appPath(second.slug, `/records/${presetId(second.companyId, "organization")}`);
  const firstListInSecond = appPath(second.slug, `/records/${presetId(workspace.companyId, "organization")}`);

  await page.goto(firstList);
  await expect(recordItem(page, "Hansen Logistik")).toBeVisible();
  const menu = await openWorkspaceSwitcher(page);
  await expect(switcherWorkspaces(menu)).toHaveText([/Browser workspace/, /Bergmann Steuern/]);
  await expect(menu.locator(`[data-workspace-id="${workspace.companyId}"]`)).toHaveAttribute("aria-current", "true");
  await expect(menu.locator(`[data-workspace-id="${second.companyId}"]`)).not.toHaveAttribute("aria-current");
  await expect(menu.getByRole("menuitem", { name: "Create workspace", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("ws-switcher-open.png") });
  await menu.locator(`[data-workspace-id="${second.companyId}"]`).click();

  await expect(page).toHaveURL(appUrlPattern(second.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Bergmann Steuern");
  expect(await activeWorkspaceOf(database, workspace)).toEqual({ lastUsed: second.companyId });
  await page.goto(secondList);
  await expect(recordItem(page, "Example organization")).toBeVisible();
  await expect(recordItem(page, "Hansen Logistik")).toHaveCount(0);
  const model = await postOk(page, "/api/v1/model/read", {});
  const typeIds = model.types.map((type: { id: string }) => type.id);
  expect(typeIds).toContain(presetId(second.companyId, "organization"));
  expect(typeIds).not.toContain(presetId(workspace.companyId, "organization"));
  await page.goto(firstListInSecond);
  await expect(page.getByRole("heading", { name: englishMessages.NotFoundPage.title, exact: true })).toBeVisible();

  await page.goto(appPath(second.slug, "/settings/workspaces"));
  await expect(page.locator(`li[data-workspace-id="${second.companyId}"]`)).toContainText("Current");
  await clickHydrated(page.getByRole("button", { name: "Switch to Browser workspace", exact: true }));
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Browser workspace");
  await page.goto(firstList);
  await expect(recordItem(page, "Hansen Logistik")).toBeVisible();
  expect(errors).toEqual([]);
});

test("switching on a slow line, with scripts still on their way, keeps the page until the other workspace is there", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  const dashboard = appPath(workspace.slug, "/dashboard");
  const heldScripts = await holdLateScripts(page, dashboard);
  await page.goto(dashboard, { waitUntil: "domcontentloaded" });
  await openSidebar(page);
  await expect.poll(() => heldScripts.length).toBeGreaterThan(0);
  const expectOldPageStayed = await leaveOnASlowLine(page);
  await page.locator("#nav-workspace-menu").click();
  await switcherWorkspaces(page.getByRole("menu")).filter({ hasText: "Bergmann Steuern" }).click();
  await expect(page).toHaveURL(appUrlPattern(second.slug, "/dashboard$"));
  await expectOldPageStayed();
  await expectCurrentWorkspace(page, "Bergmann Steuern");
  expect(errors).toEqual([]);
});

test("the command palette switches to another workspace", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  await page.goto(appPath(workspace.slug, `/records/${presetId(workspace.companyId, "organization")}`));
  await openSidebar(page);
  await page.locator("#nav-search").click();
  const dialog = page.getByRole("dialog");
  const searchIds = serverActionIds("app/components/global-search/actions.ts", "commandSearchAction");
  const searched = page.waitForResponse((response) => invokesServerAction(response.request(), searchIds));
  await page.locator("#global-search-input input").fill("Switch workspace");
  await searched;
  // The debounced search inserts a loading row above the options; let it settle before a pointer click.
  await expect(dialog.getByText(englishMessages.GlobalSearch.loading, { exact: true })).toBeHidden();
  await expect(dialog.locator("[cmdk-group-heading]").first()).toHaveText("Best match");
  const switchAction = dialog.getByRole("option").filter({ hasText: "Switch workspace…" });
  await expect(switchAction).toHaveAttribute("aria-selected", "true");
  await switchAction.click();
  const workspaces = dialog.getByRole("option");
  await expect(workspaces).toHaveText([/Bergmann Steuern/]);
  await workspaces.first().click();

  await expect(page).toHaveURL(appUrlPattern(second.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Bergmann Steuern");
  expect((await activeWorkspaceOf(database, workspace)).lastUsed).toBe(second.companyId);
  expect(errors).toEqual([]);
});

test("G then W opens the other workspaces in search, which also suggests switching", async ({
  page,
  database,
  workspace,
}) => {
  desktopOnly("Desktop keyboard journey");
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Steuern");
  await page.goto(appPath(workspace.slug, "/dashboard"));
  await openSidebar(page);
  await page.waitForLoadState("networkidle");

  const dialog = page.getByRole("dialog");
  await clickHydrated(page.locator("#nav-search"));
  const suggestion = dialog.getByRole("option").filter({ hasText: "Switch workspace…" });
  await expect(suggestion).toBeVisible();
  await expect(suggestion.locator('[data-shortcut="goWorkspaces"] kbd')).toHaveText(["G", "W"]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.keyboard.press("?");
  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(shortcuts.locator("[data-shortcut-row=goWorkspaces]")).toContainText("Switch workspace");
  await expect(shortcuts.locator("[data-shortcut-row=goWorkspaces] kbd")).toHaveText(["G", "W"]);
  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeHidden();

  await page.keyboard.press("g");
  await page.keyboard.press("w");
  await expect(dialog.getByText("Switch workspace…", { exact: true })).toBeVisible();
  const workspaces = dialog.getByRole("option");
  await expect(workspaces).toHaveText([/Bergmann Steuern/]);
  await workspaces.first().click();

  await expect(page).toHaveURL(appUrlPattern(second.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Bergmann Steuern");
  expect((await activeWorkspaceOf(database, workspace)).lastUsed).toBe(second.companyId);
  expect(errors).toEqual([]);
});

test("typing a workspace name in global search offers a switch to each other matching workspace", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const second = await addBrowserWorkspace(database, workspace, "Bergmann Workspace");
  await page.goto(appPath(workspace.slug, `/records/${presetId(workspace.companyId, "organization")}`));
  await openSidebar(page);
  await page.locator("#nav-search").click();
  const dialog = page.getByRole("dialog");
  await page.locator("#global-search-input input").fill("workspace");
  const switchOption = dialog.getByRole("option", { name: "Switch to Bergmann Workspace", exact: true });
  await expect(switchOption).toBeVisible();
  await expect(dialog.getByRole("option", { name: "Switch to Browser workspace", exact: true })).toHaveCount(0);
  await switchOption.click();

  await expect(page).toHaveURL(appUrlPattern(second.slug, "/dashboard$"));
  await expectCurrentWorkspace(page, "Bergmann Workspace");
  expect((await activeWorkspaceOf(database, workspace)).lastUsed).toBe(second.companyId);
  expect(errors).toEqual([]);
});
