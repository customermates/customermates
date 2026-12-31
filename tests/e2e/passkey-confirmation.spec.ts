import type { Page } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { expect, test } from "./fixtures";
import { openRecordDetails, rowOpener } from "./record-rows";
import { useSoftwarePasskeys } from "./software-passkeys";
import { clickHydrated } from "./workspace-switching";

const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];

/** At phone width the message lies over the buttons at the end of the page, and stays while the pointer rests on it. */
async function messageShownAndGone(page: Page, message: string) {
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: message });
  await expect(toast).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(toast).toHaveCount(0);
}

async function addPasskey(page: Page, name: string) {
  await clickHydrated(page.locator("#settings-passkeys-add"));
  const dialog = page.getByRole("dialog", { name: "Add a passkey", exact: true });
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await messageShownAndGone(page, "Passkey added");
  await expect(page.locator("[data-passkey]").filter({ hasText: name })).toBeVisible();
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width} pixels wide`, () => {
    test.use({ viewport });

    test("a protected value is saved only after a passkey, and the history says who confirmed", async ({
      page,
      context,
      database,
      companyId,
      workspace,
    }, testInfo) => {
      test.setTimeout(240_000);
      const passkeys = await useSoftwarePasskeys(context);
      const picture = (name: string) =>
        page.screenshot({
          path: testInfo.outputPath(`${name}-${viewport.width}.png`),
          animations: "disabled",
        });

      await page.goto(companyPath(companyId, "/settings/general"));
      await clickHydrated(page.locator("#settings-general-confirmation-add"));
      const early = page.getByRole("dialog", { name: "Protect a value", exact: true });
      await expect(early).toContainText("Add two passkeys to your profile first");
      await expect(early.locator("#record-confirmation-list")).toHaveCount(0);
      await picture("0-passkeys-first");
      await early.getByRole("button", { name: "Open Profile & preferences", exact: true }).click();
      await expect(page).toHaveURL(/\/settings\/profile#settings-passkeys$/);
      const section = page.locator("#settings-passkeys");
      await expect(section).toContainText("You have no passkey yet.");
      await section.scrollIntoViewIfNeeded();
      await picture("1-profile-without-passkey");
      await clickHydrated(page.locator("#settings-passkeys-add"));
      const adding = page.getByRole("dialog", { name: "Add a passkey", exact: true });
      await adding.getByRole("textbox", { name: "Name", exact: false }).fill("Phone");
      await picture("2-add-passkey");
      await adding.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(adding).not.toBeVisible();
      await messageShownAndGone(page, "Passkey added");
      await addPasskey(page, "Laptop");
      await section.scrollIntoViewIfNeeded();
      await picture("3-profile-with-two-passkeys");

      await page.goto(companyPath(companyId, "/settings/general"));
      const setting = page.locator("#settings-general-confirmation");
      await expect(setting).toContainText("No value needs a confirmation yet.");
      await clickHydrated(page.locator("#settings-general-confirmation-add"));
      const protecting = page.getByRole("dialog", { name: "Protect a value", exact: true });
      await protecting.locator("#record-confirmation-list").click();
      await page.getByRole("option", { name: "Deals", exact: true }).click();
      const field = protecting.locator("#record-confirmation-field");
      if (!(await field.textContent())?.includes("Stage")) {
        await field.click();
        await page.getByRole("option", { name: "Stage", exact: true }).click();
      }
      await protecting.locator("#record-confirmation-value").click();
      await page.getByRole("option", { name: "Won", exact: true }).click();
      await picture("4-protect-a-value");
      await protecting.getByRole("button", { name: "Protect value", exact: true }).click();
      await expect(protecting).not.toBeVisible();
      await messageShownAndGone(page, "Value protected");
      await expect(setting.locator("[data-record-confirmation]")).toContainText("Won");
      await setting.scrollIntoViewIfNeeded();
      await picture("5-protected-value");

      await page.goto(companyPath(companyId, `/records/${presetId(companyId, "deal")}`));
      await clickHydrated(page.locator("#records-add"));
      const record = page.getByRole("dialog").first();
      await record.getByRole("textbox", { name: "Name", exact: false }).fill("Yearly contract");
      await record.getByRole("combobox", { name: "Stage", exact: false }).click();
      await page.getByRole("option", { name: "Won", exact: true }).click();
      await record.getByRole("button", { name: "Save", exact: true }).click();

      const question = page.getByRole("alertdialog", { name: "Confirm this change", exact: true });
      await expect(question.getByRole("button", { name: "Confirm with passkey", exact: true })).toBeEnabled();
      await picture("6-confirm-change");
      passkeys.decline();
      await question.getByRole("button", { name: "Confirm with passkey", exact: true }).click();
      await expect(question).toContainText("The passkey was not used. Try again.");
      await expect(question.getByRole("button", { name: "Open Profile & preferences", exact: true })).toBeEnabled();
      await question.getByRole("button", { name: "Confirm with passkey", exact: true }).click();
      await expect(question).not.toBeVisible();
      await expect(rowOpener(page, "Yearly contract").first()).toBeVisible();

      await openRecordDetails(page, "Yearly contract");
      const drawer = page.getByRole("dialog").first();
      await drawer.getByRole("tab", { name: "Activities", exact: true }).click();
      await drawer
        .getByRole("button", { name: /confirmed with a passkey/ })
        .first()
        .click();
      const confirmation = page.locator("[data-passkey-confirmation]");
      await expect(confirmation).toContainText("Confirmed with a passkey by Browser Administrator");
      await picture("7-history");

      await database.query(
        'UPDATE "PasskeySession" SET "confirmedAt" = NOW() - INTERVAL \'16 minutes\' WHERE "confirmedAt" IS NOT NULL AND "sessionId" IN (SELECT "id" FROM "AuthSession" WHERE "userId" = $1)',
        [workspace.authUserId],
      );
      await page.goto(companyPath(companyId, "/settings/general"));
      const removeButton = setting.getByRole("button", { name: /^Remove protection:/ });
      const removing = page.getByRole("alertdialog", { name: "Remove this protection?", exact: true });
      await clickHydrated(removeButton);
      await removing.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(question).toContainText("asks for a passkey before a protection is removed");
      await expect(question.getByRole("button", { name: "Confirm with passkey", exact: true })).toBeEnabled();
      await picture("8-confirm-removal");
      await question.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(question).not.toBeVisible();
      await expect(removing).not.toBeVisible();
      await expect(removeButton).toBeFocused();
      await page.reload();
      await expect(setting.locator("[data-record-confirmation]")).toContainText("Won");

      await clickHydrated(removeButton);
      await removing.getByRole("button", { name: "Remove", exact: true }).click();
      await question.getByRole("button", { name: "Confirm with passkey", exact: true }).click();
      await expect(question).not.toBeVisible();
      await expect(removing).not.toBeVisible();
      await messageShownAndGone(page, "Protection removed");
      await expect(setting).toContainText("No value needs a confirmation yet.");
      await page.reload();
      await expect(setting).toContainText("No value needs a confirmation yet.");

      await database.query(
        'UPDATE "AuthSession" SET "createdAt" = NOW() - INTERVAL \'16 minutes\' WHERE "userId" = $1',
        [workspace.authUserId],
      );
      await page.goto(companyPath(companyId, "/settings/profile"));
      await expect(page.locator("#settings-passkeys-sign-in")).toBeVisible();
      await expect(page.locator("#settings-passkeys-add")).toHaveCount(0);
      await expect(section).toContainText(/added \w+ \d+, \d{4} · last used \S/);
      await section.scrollIntoViewIfNeeded();
      await picture("9-sign-in-again");
      await clickHydrated(page.locator("#settings-passkeys-sign-in"));
      await expect(page).toHaveURL(/\/auth\/signin\?callbackURL=/);
    });
  });
}

test("a browser that refuses passkeys at an IP address is told so, not blamed", async ({ page, companyId }, testInfo) => {
  await page.goto(companyPath(companyId, "/settings/profile"));
  const section = page.locator("#settings-passkeys");
  const reason = "Passkeys do not work at this address.";
  await expect(section).toContainText("You have no passkey yet.");
  if (await page.evaluate(() => typeof window.PublicKeyCredential !== "function")) {
    await expect(section).toContainText("This browser does not support passkeys.");
    await expect(section).not.toContainText(reason);
    return;
  }

  await clickHydrated(page.locator("#settings-passkeys-add"));
  const dialog = page.getByRole("dialog", { name: "Add a passkey", exact: true });
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill("Phone");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(dialog).toContainText(reason);
  await expect(dialog).not.toContainText("The passkey was not used.");
  await page.screenshot({ path: testInfo.outputPath("wrong-address.png"), animations: "disabled" });
});
