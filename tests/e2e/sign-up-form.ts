import type { Page } from "@playwright/test";

import { clickHydrated, expectHydrated } from "./workspace-switching";

type SignUp = { email: string; password: string; cta: string };

export async function submitSignUpForm(page: Page, { email, password, cta }: SignUp) {
  await expectHydrated(page.locator("#email"));
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await clickHydrated(page.getByRole("button", { name: cta, exact: true }));
}
