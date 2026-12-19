import type { Page } from "@playwright/test";

import { expect } from "./fixtures";
import { clickHydrated, expectHydrated } from "./workspace-switching";

type SignUp = { email: string; password: string; cta: string };

export async function submitSignUpForm(page: Page, { email, password, cta }: SignUp) {
  await expectHydrated(page.locator("#email"));
  await page.locator("#email").fill(email);
  await expect(page.locator('[data-reveal-state="open"]').filter({ has: page.locator("#confirmEmail") })).toBeVisible();
  await page.locator("#confirmEmail").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#confirmPassword").fill(password);
  await clickHydrated(page.getByRole("button", { name: cta, exact: true }));
}
