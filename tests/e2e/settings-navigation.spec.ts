import { randomUUID } from "node:crypto";

import { presetId } from "../../features/records/crm-preset";
import { collectPageErrors, expect, test } from "./fixtures";
import { secondUser } from "./second-user";
import { openMenu, openSidebar } from "./sidebar";
import { e2eAppMode, expectHydrated } from "./workspace-switching";
import { appPath, appUrlPattern, companyPath, companyUrlPattern, pagePath, publicUrlPattern } from "./app-paths";

test("settings live in one area reached from the workspace menu, with Back to the work page", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const deals = companyPath(companyId, `/records/${presetId(companyId, "deal")}`);
  await page.goto(deals);
  await page.waitForLoadState("networkidle");

  await test.step("the sidebar holds only work", async () => {
    await openSidebar(page);
    for (const removed of ["Workspace", "Admin"])
      await expect(page.locator(`[data-sidebar-section-label="${removed}"]`)).toHaveCount(0);
    for (const removed of [
      "#nav-profile",
      "#nav-company",
      "#nav-documentation",
      "#nav-feedback",
      "#nav-customize-sidebar",
    ])
      await expect(page.locator(removed)).toHaveCount(0);
  });

  await test.step("the workspace menu opens Settings on Profile & preferences", async () => {
    const menu = await openMenu(page, "#nav-workspace-menu");
    await expect(menu.locator("[data-workspace-id]")).toHaveText([/Browser workspace$/]);
    await expect(menu.getByRole("menuitem").nth(2)).toHaveText("Invite members");
    const items = [
      expect.stringMatching(/Browser workspace$/),
      "New workspace",
      "Invite members",
      "Members",
      "Settings",
    ];
    expect((await menu.getByRole("menuitem").allTextContents()).slice(0, 6)).toEqual(
      e2eAppMode() === "self-hosted" ? items : [...items, expect.stringMatching(/^Billing/)],
    );
    await menu.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await expect(page).toHaveURL(companyUrlPattern(companyId, "/settings/profile$"));
    await openSidebar(page);
    const nav = page.locator("[data-area-nav]");
    await expect(nav.locator('[data-area-nav-group="account"]')).toContainText("Profile & preferences");
    await expect(nav.locator('[data-area-nav-group="workspace"]')).toContainText("Members");
    await expect(page.locator("#nav-settings-profile")).toHaveAttribute("data-active", "true");
    await expect(page.locator("#nav-search")).toHaveCount(0);
    await expect(page.locator("[data-sidebar-section]")).toHaveCount(0);
  });

  await test.step("agents, webhooks, incoming webhooks and the webhook log are separate pages in the area nav", async () => {
    const workspaceGroup = page.locator('[data-area-nav-group="workspace"]');
    const items = await workspaceGroup
      .locator("a[id^='nav-settings-']")
      .evaluateAll((links) => links.map((link) => link.id));
    expect(items.slice(items.indexOf("nav-settings-agents"))).toEqual([
      "nav-settings-agents",
      "nav-settings-webhooks",
      "nav-settings-incoming-webhooks",
      "nav-settings-webhook-deliveries",
    ]);
    // The channels and the API keys are on one page, Connections, in both editions.
    for (const merged of ["#nav-settings-channels", "#nav-settings-api-keys"])
      await expect(page.locator(merged)).toHaveCount(0);
    const accountItems = await page
      .locator('[data-area-nav-group="account"]')
      .locator("a[id^='nav-settings-']")
      .evaluateAll((links) => links.map((link) => link.id));
    expect(accountItems).toEqual(["nav-settings-profile", "nav-settings-workspaces", "nav-settings-connections"]);
    await page.locator("#nav-settings-webhooks").click();
    await expect(page).toHaveURL(companyUrlPattern(companyId, "/settings/webhooks$"));
    await expect(page.locator('[data-slot="segmented-control-list"]')).toHaveCount(0);
    await openSidebar(page);
    await page.locator("#nav-settings-webhook-deliveries").click();
    await expect(page).toHaveURL(companyUrlPattern(companyId, "/settings/webhook-deliveries$"));
    await openSidebar(page);
    await expect(page.locator("#nav-settings-webhook-deliveries")).toHaveAttribute("data-active", "true");
    await expect(page.locator("#nav-settings-webhooks")).toHaveAttribute("data-active", "false");
  });

  await test.step("Back returns to the page Settings was opened from", async () => {
    await openSidebar(page);
    await page.locator("#nav-area-back").click();
    await expect(page).toHaveURL(new RegExp(`${deals}$`));
    await openSidebar(page);
    await expect(page.locator("[data-area-nav]")).toHaveCount(0);
  });

  await test.step("the old profile and company routes lead to their Settings pages", async () => {
    for (const [removed, current] of [
      ["profile/settings", "settings/profile"],
      ["company/members", "settings/members"],
      ["company/webhook-deliveries", "settings/webhook-deliveries"],
    ] as const) {
      const response = await page.request.get(`/en/${removed}`, { maxRedirects: 0 });
      expect(response.status(), removed).toBe(308);
      const location = new URL(response.headers().location ?? "", "http://localhost");
      expect(location.pathname, removed).toBe("/en/dashboard");
      expect(location.searchParams.get("open"), removed).toBe(`/${current}`);
    }
  });

  expect(errors).toEqual([]);
});

test("the personal menu holds profile, theme, language, docs, feedback and customize", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await page.goto(appPath(workspace.slug, "/dashboard"));
  await page.waitForLoadState("networkidle");

  let menu = await openMenu(page, "#nav-personal-menu");
  for (const item of ["Profile & preferences", "Documentation", "Send feedback", "Customize sidebar", "Sign out"])
    await expect(menu.getByRole("menuitem", { name: item, exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: /^Keyboard shortcuts/ }).click();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveCount(0);
  menu = await openMenu(page, "#nav-personal-menu");

  await menu.getByRole("menuitem", { name: "Theme", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect
    .poll(
      async () =>
        (await database.query<{ theme: string }>('SELECT theme FROM "User" WHERE id=$1', [workspace.userId])).rows[0]
          ?.theme,
    )
    .toBe("dark");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  menu = await openMenu(page, "#nav-personal-menu");
  await menu.getByRole("menuitem", { name: "Send feedback", exact: true }).click();
  const feedback = page.getByRole("dialog", { name: "Share your feedback" });
  await expect(feedback).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(feedback).toHaveCount(0);

  menu = await openMenu(page, "#nav-personal-menu");
  await menu.getByRole("menuitem", { name: "Documentation", exact: true }).click();
  await expect(page).toHaveURL(publicUrlPattern("/docs$"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-header-trial]")).toHaveCount(0);
  await page.goBack();

  menu = await openMenu(page, "#nav-personal-menu");
  await menu.getByRole("menuitem", { name: "Profile & preferences", exact: true }).click();
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/settings/profile$"));

  menu = await openMenu(page, "#nav-personal-menu");
  await menu.getByRole("menuitem", { name: /^Language/ }).click();
  await page.getByRole("menuitemradio", { name: "Deutsch", exact: true }).click();
  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/settings/profile$", "de"));
  await expect
    .poll(
      async () =>
        (
          await database.query<{ language: string }>('SELECT "displayLanguage" AS language FROM "User" WHERE id=$1', [
            workspace.userId,
          ])
        ).rows[0]?.language,
    )
    .toBe("de");
  expect(errors).toEqual([]);
});

test("profile settings show the unsaved-changes bar only while edits are pending", async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto(pagePath(page, "/settings/profile"));
  await page.waitForLoadState("networkidle");
  const firstName = page.locator("#settings-profile-first-name");
  await expectHydrated(firstName);
  const bar = page.locator("[data-slot='unsaved-changes-bar']");
  const original = await firstName.inputValue();
  const edited = `${original} edited`;
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  const cleanTop = (await firstName.boundingBox())?.y;

  await firstName.fill(edited);
  await expect(bar).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Unsaved changes" })).toHaveCount(1);
  await expect(bar).toContainText("Unsaved changes");
  expect((await firstName.boundingBox())?.y).toBe(cleanTop);
  await page.locator("#settings-profile-cancel").click();
  await expect(bar).toHaveCount(0);
  await expect(firstName).toHaveValue(original);

  await firstName.fill(edited);
  await page.locator("#settings-profile-save").click();
  await expect(bar).toHaveCount(0);
  await openSidebar(page);
  await expect(page.locator("#nav-personal-menu")).toContainText(edited);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expectHydrated(firstName);
  await expect(firstName).toHaveValue(edited);

  await firstName.fill(original);
  await expect(bar).toBeVisible();
  await page.locator("#settings-profile-save").click();
  await expect(bar).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a member whose role has no Members & Roles access opens and saves Profile & preferences", async ({
  page,
  browser,
  database,
  companyId,
}, testInfo) => {
  const model = await page.request.post("/api/v1/model/read", { data: {} });
  const { revision } = (await model.json()) as { revision: number };
  const saved = await page.request.post("/api/v1/roles/save", {
    data: {
      name: `No Members & Roles ${randomUUID().slice(0, 6)}`,
      description: "Members & Roles read access None",
      permissions: [{ resource: "users", actions: [] }],
      recordGrants: [],
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const roleId = ((await saved.json()) as { role: { id: string } }).role.id;
  const member = await secondUser(browser, database, companyId, testInfo, roleId);
  try {
    await member.page.goto(companyPath(companyId, "/settings/profile"));
    await member.page.waitForLoadState("networkidle");
    const firstName = member.page.locator("#settings-profile-first-name");
    await expectHydrated(firstName);
    await expect(firstName).toHaveValue("Second");

    await firstName.fill("Renamed");
    await member.page.locator("#settings-profile-save").click();
    await expect(member.page.locator("[data-slot='unsaved-changes-bar']")).toHaveCount(0);
    await openSidebar(member.page);
    await expect(member.page.locator("#nav-personal-menu")).toContainText("Renamed Person");

    await member.page.reload();
    await member.page.waitForLoadState("networkidle");
    await expect(firstName).toHaveValue("Renamed");
    expect(member.errors).toEqual([]);
  } finally {
    await member.close();
  }
});

test("long profile email stays inside the phone viewport", async ({ page, database, workspace }) => {
  const email = `${"long-profile-address-".repeat(5)}@example.test`;
  await database.query('UPDATE "AuthUser" SET email=$1 WHERE id=$2', [email, workspace.authUserId]);
  await database.query('UPDATE "User" SET email=$1 WHERE id=$2', [email, workspace.userId]);
  for (const theme of ["light", "dark"] as const) {
    await database.query('UPDATE "User" SET theme=$1 WHERE id=$2', [theme, workspace.userId]);
    const themed = await page.context().newPage();
    const errors = collectPageErrors(themed);
    await themed.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await themed.emulateMedia({ colorScheme: theme });
    await themed.setViewportSize({ width: 390, height: 1000 });
    await themed.goto(appPath(workspace.slug, "/settings/profile", "de"));
    await themed.waitForLoadState("networkidle");
    const address = themed
      .locator("form")
      .filter({ has: themed.locator("#settings-profile-first-name") })
      .getByText(email, { exact: true });
    await expect(address).toBeVisible();
    const box = await address.boundingBox();
    if (!box) throw new Error("Profile email is missing");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    await expect(address).toHaveCSS("text-overflow", "ellipsis");
    expect(errors).toEqual([]);
    await themed.close();
  }
});
