import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { createRecord } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { cutControls, sidewaysOverflow } from "./layout-checks";
import { e2eAppMode } from "./workspace-switching";

const { NavigationBar, Planner, RecordModel, SettingsNav } = englishMessages;

const PAGES: [path: string, heading: string][] = [
  ["/dashboard", NavigationBar.dashboard],
  ["/calendar", Planner.title],
  ["/notifications", NavigationBar.notifications],
  ["/wiki", NavigationBar.wiki],
  ["/automations", NavigationBar.automations],
  ["/trash", NavigationBar.trash],
  ["/configure", RecordModel.configure],
  ["/settings/profile", SettingsNav.profile],
  ["/settings/workspaces", SettingsNav.workspaces],
  ["/settings/connections", SettingsNav.connections],
  ["/settings/general", SettingsNav.general],
  ["/settings/members", SettingsNav.members],
  ["/settings/roles", SettingsNav.roles],
  ["/settings/activity", SettingsNav.activity],
  ["/settings/agents", SettingsNav.agents],
  ["/settings/webhooks", SettingsNav.webhooks],
  ["/settings/incoming-webhooks", SettingsNav.incomingWebhooks],
  ["/settings/webhook-deliveries", SettingsNav.deliveries],
];

const CLOUD_PAGES: [path: string, heading: string][] = [
  ["/inbox", NavigationBar.inbox],
  ["/settings/billing", SettingsNav.billing],
];

test("every page of the app has one first-level heading: its name in the top bar", async ({ page, companyId }) => {
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  const contacts = presetId(companyId, "contact");
  const pages: [path: string, heading: string, title?: string][] = [
    ...PAGES,
    ...(e2eAppMode() === "self-hosted" ? [] : CLOUD_PAGES),
    [`/records/${contacts}`, "Contacts"],
    [`/configure?typeId=${contacts}`, "Contacts", RecordModel.configure],
  ];

  for (const [path, heading, title = heading] of pages) {
    await page.goto(companyPath(companyId, path));
    if (path !== "/settings/billing") await expect(page, path).toHaveTitle(`${title} | Customermates`);
    await expect(page.locator("h1"), path).toHaveText([heading]);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator("h1"), path).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("a name that is too long for the top bar ends with dots and pushes no button away", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const name = "Organization with a very long name ".repeat(6).trim();
  const { recordId } = await createRecord(page, companyId, "organization", { name });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}/${recordId}`));

  expect((await page.title()).startsWith(`${name} · `)).toBe(true);

  const bar = page.locator("header.sticky");
  const label = bar.locator("h1").getByText(name, { exact: true });
  await expect(label).toHaveCSS("text-overflow", "ellipsis");
  await expect.poll(() => label.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await cutControls(bar)).toEqual([]);
  expect(await sidewaysOverflow(page, { within: "header.sticky" })).toEqual({ scroll: 0, wide: [] });
  expect(errors).toEqual([]);
});
