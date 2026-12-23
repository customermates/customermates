import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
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
  const pages = [
    ...PAGES,
    ...(e2eAppMode() === "self-hosted" ? [] : CLOUD_PAGES),
    [`/records/${contacts}`, "Contacts"],
    [`/configure?typeId=${contacts}`, "Contacts"],
  ];

  for (const [path, heading] of pages) {
    await page.goto(companyPath(companyId, path));
    await expect(page.locator("h1"), path).toHaveText([heading]);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator("h1"), path).toBeVisible();
  }
  expect(errors).toEqual([]);
});
