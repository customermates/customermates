import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { companyPath, publicPath } from "./app-paths";
import { addFromConfigure, configureDrawer, openConfigure } from "./configure";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { walkPopover } from "./popover-keyboard";
import { clickHydrated } from "./workspace-switching";

const { Automations, DocsPage, RecordModel } = englishMessages;

test("the notifications open, take the keyboard and give it back", async ({ page, companyId }) => {
  desktopOnly("On a phone the bell leads to the page of the notifications");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  await walkPopover(page, page.locator("#nav-notifications"));
  expect(errors).toEqual([]);
});

test("the search of a popover inside a dialog is ready to type in, and on a phone the list stays in view", async ({
  page,
  companyId,
  isMobile,
}) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/configure"));
  await openConfigure(page);
  await addFromConfigure(page, "List");
  const drawer = configureDrawer(page);
  await walkPopover(page, drawer.locator("#icon"), async (popover) => {
    const search = popover.getByRole("textbox", { name: RecordModel.iconSearch, exact: true });
    if (isMobile) await expect(search).not.toBeFocused();
    else await expect(search).toBeFocused();
  });
  await expect(drawer).toBeVisible();
  expect(errors).toEqual([]);
});

test("the steps of an automation open at their + and give the keyboard back to it", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/automations"));
  await clickHydrated(page.locator("#automations-add"));
  await page.locator('[data-create-palette-template="welcomeSubmission"]').click();
  const builder = page.getByRole("dialog", { name: "New automation" });
  const add = builder.getByRole("button", { name: Automations.canvas.addAfter.replace("“{step}”", "") }).first();
  await walkPopover(page, add);
  await expect(builder).toBeVisible();
  expect(errors).toEqual([]);
});

test("the actions of a documentation page open for the keyboard", async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto(publicPath("/docs/app-inbox"));
  await walkPopover(page, page.getByRole("button", { name: DocsPage.open, exact: true }).filter({ visible: true }));
  expect(errors).toEqual([]);
});
