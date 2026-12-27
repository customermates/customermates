import { randomUUID } from "node:crypto";

import type { Browser, Page, TestInfo } from "@playwright/test";
import type { Client } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { expect, test } from "./fixtures";
import { openOnboardingAsNewLogin } from "./onboarding-login";
import { submitSignUpForm } from "./sign-up-form";
import { leaveOnASlowLine } from "./slow-line";
import { emailLinks, sentEmailsTo } from "./transactional-mail";
import { anonymous } from "./view-sharing-helpers";
import { clickHydrated, e2eAppMode, expectHydrated } from "./workspace-switching";

const PASSWORD = "SignupHorse123!";
const code = englishMessages.EmailCode;

async function submitPasswordSignUp(page: Page, email: string) {
  await page.goto("/en/auth/signup");
  await expect(page.locator("#confirmEmail, #confirmPassword")).toHaveCount(0);
  await submitSignUpForm(page, { email, password: PASSWORD, cta: englishMessages.SignUpForm.signUpCta });
  await expect(page).toHaveURL(/\/en\/auth\/verify-email$/, { timeout: 30_000 });
  await expect(page.locator("#verify-email-code")).toBeVisible();
  await expect(page.locator("#verify-email-existing-account")).toHaveText(
    englishMessages.VerifyEmailCard.existingAccountNote,
  );
}

async function signUpWithPassword(browser: Browser, testInfo: TestInfo, name: string) {
  const visitor = await anonymous(browser, testInfo);
  const email = `${name}-${randomUUID()}@onboarding.test`;
  await submitPasswordSignUp(visitor.page, email);
  return { ...visitor, email };
}

async function hasSession(page: Page) {
  return (await page.context().cookies()).some((cookie) => cookie.name.endsWith("app.session_token"));
}

async function continueToTheWizard(page: Page) {
  await expect(page).toHaveURL(/\/en\/onboarding(?:\?.*)?$/, { timeout: 30_000 });
  const choices = page.getByRole("group", { name: englishMessages.OnboardingChoice.optionsLabel, exact: true });
  await clickHydrated(
    choices.getByRole("button", { name: new RegExp(`^${englishMessages.OnboardingChoice.create.title}`) }),
  );
  await expect(page).toHaveURL(/\/en\/onboarding\/wizard(?:\?intent=[\w.-]+)?$/);
  await expect(page.locator("#firstName")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#onboarding-confirm-email")).toHaveCount(0);
}

async function mailedCode(email: string): Promise<string> {
  await expect.poll(() => sentEmailsTo(email).length, { timeout: 30_000 }).toBeGreaterThan(0);
  const subject = sentEmailsTo(email).at(-1)?.subject ?? "";
  const match = /^(\d{6}) /.exec(subject);
  if (!match) throw new Error(`no confirmation code in the subject "${subject}"`);
  return match[1];
}

function wrongCode(right: string) {
  return right === "000000" ? "111111" : "000000";
}

async function isVerified(database: Client, email: string) {
  const { rows } = await database.query<{ emailVerified: boolean }>(
    'SELECT "emailVerified" FROM "AuthUser" WHERE email=$1',
    [email],
  );
  return rows[0]?.emailVerified;
}

async function enterCode(page: Page, value: string, field = page.locator("#verify-email-code")) {
  await expectHydrated(field);
  await field.fill(value);
}

test.describe("email confirmation code", () => {
  test.skip(e2eAppMode() !== "cloud", "Password sign-ups confirm their email before onboarding on the cloud");

  test("a password sign-up signs in only once the code from the mail is right, and a wrong code shows an error", async ({
    browser,
    database,
  }, testInfo) => {
    test.setTimeout(120_000);
    const owner = await signUpWithPassword(browser, testInfo, "code-owner");
    try {
      const { page } = owner;
      expect(await hasSession(page)).toBe(false);
      const right = await mailedCode(owner.email);
      const [mail] = sentEmailsTo(owner.email);
      expect(mail.subject).toBe(englishMessages.VerifyEmail.subject.replace("{code}", right));
      expect(mail.html).toContain(right);
      expect(mail.html).not.toMatch(/verify-email\?token=|\/api\/auth\/verify-email/);
      await expect(page.getByText(owner.email, { exact: true })).toBeVisible();

      await enterCode(page, wrongCode(right));
      await expect(page.getByRole("alert").filter({ hasText: code.errors.invalid })).toBeVisible();
      await expect(page.locator("#verify-email-code")).toHaveAttribute("aria-invalid", "true");
      expect(await isVerified(database, owner.email)).toBe(false);
      expect(await hasSession(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath("confirm-email-wrong-code.png"), fullPage: true });

      await enterCode(page, right);
      await continueToTheWizard(page);
      expect(await isVerified(database, owner.email)).toBe(true);
      expect(await hasSession(page)).toBe(true);
      expect(owner.errors).toEqual([]);
    } finally {
      await owner.close();
    }
  });

  test("after the right code on a slow line its page stays until the next one is there", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const owner = await signUpWithPassword(browser, testInfo, "code-slow-line");
    try {
      const { page } = owner;
      const right = await mailedCode(owner.email);
      const expectOldPageStayed = await leaveOnASlowLine(page, {
        file: "app/[locale]/(public)/auth/actions.ts",
        name: "verifyEmailCodeAction",
      });
      await enterCode(page, right);
      await continueToTheWizard(page);
      await expectOldPageStayed();
      expect(owner.errors).toEqual([]);
    } finally {
      await owner.close();
    }
  });

  test("signing up with a registered address answers like a new sign-up and mails that account a sign-in link", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const first = await signUpWithPassword(browser, testInfo, "code-taken");
    const second = await anonymous(browser, testInfo);
    try {
      await mailedCode(first.email);
      const mailsBefore = sentEmailsTo(first.email).length;

      await submitPasswordSignUp(second.page, first.email);
      expect(await hasSession(second.page)).toBe(false);
      await expect(second.page.getByText(first.email, { exact: true })).toBeVisible();

      await expect.poll(() => sentEmailsTo(first.email).length, { timeout: 30_000 }).toBe(mailsBefore + 1);
      expect(sentEmailsTo(first.email).at(-1)?.subject).toBe(englishMessages.MagicLinkEmail.subject);
      expect(second.errors).toEqual([]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test("a sign-in link that removed the password of the sign-up says so once and leads to a new password", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const first = await signUpWithPassword(browser, testInfo, "password-removed");
    const second = await anonymous(browser, testInfo);
    try {
      const { page } = second;
      const { email } = first;
      const newestLink = async (subject: string) => {
        await expect.poll(() => sentEmailsTo(email).at(-1)?.subject, { timeout: 30_000 }).toBe(subject);
        const link = emailLinks(sentEmailsTo(email).at(-1)!).find((href) => href.includes("/api/auth/"));
        if (!link) throw new Error(`The mail "${subject}" has no link back to the app`);
        return link;
      };
      const notice = page.getByText(englishMessages.PasswordRemovedNotice.body, { exact: true });

      await submitPasswordSignUp(page, email);
      await page.goto(await newestLink(englishMessages.MagicLinkEmail.subject));
      await expect(page).toHaveURL(/\/en\/onboarding(?:\?.*)?$/, { timeout: 30_000 });
      await expect(notice).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("password-removed.png") });
      await expect
        .poll(async () => (await page.context().cookies()).some(({ name }) => name === "app.password_removed"))
        .toBe(false);
      await page.getByRole("button", { name: englishMessages.PasswordRemovedNotice.setPassword, exact: true }).click();
      await expect(
        page.getByText(englishMessages.ForgotPasswordForm.sentBody.replace("{email}", email), { exact: true }),
      ).toBeVisible();

      await page.reload();
      await expectHydrated(
        page.getByRole("button", { name: new RegExp(`^${englishMessages.OnboardingChoice.create.title}`) }),
      );
      await expect(notice).toHaveCount(0);

      await page.goto(await newestLink(englishMessages.ResetPassword.subject));
      await expect(page).toHaveURL(/\/en\/auth\/reset-password\?token=/);
      const newPassword = `${PASSWORD}New`;
      await expectHydrated(page.locator("#password"));
      await page.locator("#password").fill(newPassword);
      await page.locator("#confirmPassword").fill(newPassword);
      await page.getByRole("button", { name: englishMessages.Common.actions.reset, exact: true }).click();
      await expect(page).toHaveURL(/\/en\/auth\/signin$/);
      await expectHydrated(page.locator("#email"));
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(newPassword);
      await clickHydrated(page.getByRole("button", { name: englishMessages.SignInForm.signInCta, exact: true }));
      await expect(page).toHaveURL(/\/en\/onboarding(?:\?.*)?$/, { timeout: 30_000 });
      await expect(notice).toHaveCount(0);
      expect(second.errors).toEqual([]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test("two browsers sign up with one address: the code works in the first, the second gets sign-in links", async ({
    browser,
    database,
  }, testInfo) => {
    test.setTimeout(150_000);
    const first = await signUpWithPassword(browser, testInfo, "code-two-browsers");
    const second = await anonymous(browser, testInfo);
    try {
      const right = await mailedCode(first.email);
      await submitPasswordSignUp(second.page, first.email);
      await expect.poll(() => sentEmailsTo(first.email).length, { timeout: 30_000 }).toBe(2);

      await enterCode(second.page, right);
      await expect(second.page.getByRole("alert").filter({ hasText: code.errors.invalid })).toBeVisible();
      expect(await isVerified(database, first.email)).toBe(false);
      expect(await hasSession(second.page)).toBe(false);

      await second.page.locator("#verify-email-resend").click();
      await expect(second.page.getByText(code.sent.replace("{email}", first.email), { exact: true })).toBeVisible();
      await expect.poll(() => sentEmailsTo(first.email).length, { timeout: 30_000 }).toBe(3);
      expect(sentEmailsTo(first.email).at(-1)?.subject).toBe(englishMessages.MagicLinkEmail.subject);

      await enterCode(first.page, right);
      await continueToTheWizard(first.page);
      expect(await isVerified(database, first.email)).toBe(true);
      expect([...first.errors, ...second.errors]).toEqual([]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test("only the browser that signed up can confirm the address: another browser gets nowhere with the code", async ({
    browser,
    database,
  }, testInfo) => {
    test.setTimeout(150_000);
    const owner = await signUpWithPassword(browser, testInfo, "code-signup");
    const stranger = await anonymous(browser, testInfo);
    const otherLogin = await openOnboardingAsNewLogin(browser, database, { emailVerified: false, name: "Other Login" });
    try {
      const right = await mailedCode(owner.email);

      await stranger.page.goto("/en/auth/verify-email");
      await expect(stranger.page.getByText(englishMessages.VerifyEmailCard.signedOutBody, { exact: true })).toBeVisible();
      await expect(stranger.page.locator("#verify-email-code")).toHaveCount(0);

      await enterCode(otherLogin.page, right, otherLogin.page.locator("#onboarding-confirm-email-code"));
      await expect(otherLogin.page.getByRole("alert").filter({ hasText: code.errors.invalid })).toBeVisible();
      expect(await isVerified(database, owner.email)).toBe(false);
      expect(await isVerified(database, otherLogin.email)).toBe(false);

      await enterCode(owner.page, right);
      await continueToTheWizard(owner.page);
      expect(await isVerified(database, owner.email)).toBe(true);
      await expect(otherLogin.page.locator("#onboarding-confirm-email")).toBeVisible();
    } finally {
      await owner.close();
      await stranger.close();
      await otherLogin.context.close();
    }
  });
});

test("going back from the page for the code shows the sign-up form as it was typed, and a corrected address gets a code", async ({
  browser,
}, testInfo) => {
  test.skip(e2eAppMode() === "demo", "Demo mode has no sign-up");
  test.setTimeout(120_000);
  const visitor = await signUpWithPassword(browser, testInfo, "mistyped");
  try {
    const { page, email } = visitor;
    const { signUpCta } = englishMessages.SignUpForm;
    const typed = { email, password: PASSWORD };

    await page.getByRole("link", { name: englishMessages.VerifyEmailCard.changeAddress, exact: true }).click();
    await expect(page).toHaveURL(/\/en\/auth\/signup$/);
    await expect(page.locator("#email")).toHaveValue(email);
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/auth\/verify-email$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/en\/auth\/signup$/);
    for (const [id, value] of Object.entries(typed)) await expect(page.locator(`#${id}`)).toHaveValue(value);
    await expect(page.getByRole("button", { name: signUpCta, exact: true })).toBeEnabled();

    await page.goForward();
    await expect(page).toHaveURL(/\/en\/auth\/verify-email$/);
    await expect(page.locator("#verify-email-code")).toBeVisible();
    await expect(page.getByText(email, { exact: true })).toBeVisible();

    await page.goBack();
    const corrected = `corrected-${randomUUID()}@onboarding.test`;
    await submitSignUpForm(page, { email: corrected, password: PASSWORD, cta: signUpCta });
    await expect(page).toHaveURL(/\/en\/auth\/verify-email$/, { timeout: 30_000 });
    await expect(page.locator("#verify-email-code")).toBeVisible();
    await expect(page.getByText(corrected, { exact: true })).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("an old confirmation link lands on the email verification page, which asks for a code instead", async ({
  browser,
}, testInfo) => {
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const callbackURL = encodeURIComponent("/auth/verify-email?verified=1");
    await page.goto(`/api/auth/verify-email?token=${randomUUID()}&callbackURL=${callbackURL}`);
    await expect(page).toHaveURL(/\/en\/auth\/verify-email\?link=retired$/);
    await expect(page.getByText(englishMessages.VerifyEmailCard.retiredLinkSignedOut, { exact: true })).toBeVisible();
    await expect(page.getByText(englishMessages.VerifyEmailCard.signedOutBody, { exact: true })).toBeVisible();

    const { signInCta } = englishMessages.AuthMethods.magicLink;
    await clickHydrated(page.getByRole("button", { name: signInCta, exact: true }));
    await expect(page).toHaveURL(/\/en\/auth\/signin$/);
    await expect(page.getByRole("button", { name: signInCta, exact: true })).toBeVisible();
    await expect(page.locator("#password")).toHaveCount(0);
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});
