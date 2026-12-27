import type { Browser, Page, TestInfo } from "@playwright/test";
import type { Client } from "pg";
import type { AppLocale } from "../../i18n/locale-registry";

import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";

import { APP_LOCALES } from "../../i18n/locale-registry";
import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import polishMessages from "../../i18n/locales/pl.json" with { type: "json" };
import { appPath, appUrlPattern, companyPath, publicPath, publicUrlPattern, recordRedirects } from "./app-paths";
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { openOnboardingAsNewLogin } from "./onboarding-login";
import { leaveOnASlowLine } from "./slow-line";
import { switchTabAndReturn } from "./tabs";
import { emailLinks, emailText, sentEmailsTo } from "./transactional-mail";
import { anonymous } from "./view-sharing-helpers";
import { uniqueWorkspaceName } from "./workspace-names";
import { clickHydrated, e2eAppMode, expectHydrated } from "./workspace-switching";

const PHONE = { width: 390, height: 844 };

function strongPassword() {
  return `${randomBytes(12).toString("hex")}Aa1!`;
}

async function loginEmail(database: Client, authUserId: string) {
  const { rows } = await database.query<{ email: string }>('SELECT email FROM "AuthUser" WHERE id=$1', [authUserId]);
  return rows[0].email;
}

async function seedPassword(database: Client, authUserId: string) {
  const password = strongPassword();
  await database.query(
    'INSERT INTO "AuthAccount" (id,"accountId","providerId","userId",password,"updatedAt") VALUES ($1,$2,\'credential\',$2,$3,NOW())',
    [randomUUID(), authUserId, await hashPassword(password)],
  );
  return password;
}

async function openSignInOnPhone(
  browser: Browser,
  testInfo: TestInfo,
  database: Client,
  login: { userId: string; locale: AppLocale },
) {
  await database.query('UPDATE "User" SET "displayLanguage"=$2 WHERE id=$1', [login.userId, login.locale]);
  const visitor = await anonymous(browser, testInfo, { locale: login.locale, viewport: PHONE });
  await visitor.page.goto(publicPath("/auth/signin", login.locale));
  await expectHydrated(visitor.page.locator("#email"));
  return visitor;
}

async function submitPassword(page: Page, email: string, password: string, cta: string) {
  await expectHydrated(page.locator("#email"));
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await clickHydrated(page.getByRole("button", { name: cta, exact: true }));
}

async function linkFromMail(address: string, subject: string) {
  const mails = () => sentEmailsTo(address).filter((mail) => mail.subject === subject);
  await expect.poll(() => mails().length, { timeout: 30_000 }).toBe(1);
  const link = emailLinks(mails()[0]).find((href) => href.startsWith(`${localE2eEnvironment().baseUrl}/api/auth/`));
  if (!link) throw new Error(`The mail "${subject}" has no link back to the app`);
  return link;
}

// The app page is left first: what it still asks for without its session would count as an error of the next page.
async function endSession(page: Page) {
  await page.goto("about:blank");
  await page.context().clearCookies({ name: /session/ });
}

test("the sign-in page is served prerendered, with the form already in the document", async ({
  browser,
  request,
}, testInfo) => {
  cloudOnly("The self-hosted build renders its pages on first request");
  const response = await request.get(publicPath("/auth/signin"));
  expect(response.status()).toBe(200);
  expect(response.headers()["x-nextjs-prerender"]).toMatch(/^1(, 1)*$/);
  const html = await response.text();
  expect(html).toContain('id="email"');
  expect(html).toContain('id="password"');

  const visitor = await anonymous(browser, testInfo);
  try {
    await visitor.page.goto(publicPath("/auth/signin"));
    await expect(visitor.page.locator('[data-sign-in-entry="ready"]')).toBeAttached();
    await expect(visitor.page.locator("#email")).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

// The next page keeps loading until the returned function lets an image through that its load event waits for.
async function holdLoadEvent(page: Page) {
  const image = "/held-back-by-the-test.svg";
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${image}`, async (route) => {
    await released;
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.addInitScript((src) => {
    Object.assign(window, { heldBack: Object.assign(new Image(), { src }) });
  }, image);
  return release;
}

async function expectFetchedAfterLoading(page: Page, nextPage: string) {
  const fetches = () =>
    page.evaluate((path) => {
      const [{ loadEventStart }] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      return performance
        .getEntriesByType("resource")
        .filter(({ name }) => new URL(name).pathname.endsWith(path))
        .map(({ startTime }) => (loadEventStart > 0 && startTime >= loadEventStart ? "afterwards" : "too early"));
    }, nextPage);
  await expect.poll(fetches).toContain("afterwards");
  expect(await fetches()).not.toContain("too early");
}

test("the sign-in page loads first, and then the sign-up page behind its link", async ({ browser }, testInfo) => {
  test.skip(e2eAppMode() === "demo", "Demo mode has no sign-up");
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const finishLoading = await holdLoadEvent(page);
    await page.goto(publicPath("/auth/signin"), { waitUntil: "commit" });
    await expect(page.locator('[data-sign-in-entry="ready"]')).toBeAttached();
    expect(await page.evaluate(() => document.readyState)).not.toBe("complete");
    finishLoading();

    await expectFetchedAfterLoading(page, "/auth/signup");
    await page.locator('form a[href$="/auth/signup"]').click();
    await expect(page).toHaveURL(publicUrlPattern("/auth/signup$"));
    await expect(page.locator("#email")).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("every way to sign in can be read in full on its tab, in each language and down to a small phone", async ({
  browser,
}, testInfo) => {
  test.skip(e2eAppMode() !== "cloud", "Only the cloud has all three tabs");
  test.setTimeout(120_000);
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const cutOff: string[] = [];
    for (const locale of APP_LOCALES) {
      await page.goto(publicPath("/auth/signin", locale));
      const tabs = page.getByRole("tab");
      await expect(tabs).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const width of [320, PHONE.width, 1280]) {
        await page.setViewportSize({ width, height: PHONE.height });
        const labels = await page
          .locator('[role="tab"] > span')
          .evaluateAll((all) =>
            all.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent),
          );
        cutOff.push(...labels.map((label) => `${locale} ${width}: ${label}`));
      }
    }
    expect(cutOff).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("a signed-in visitor who opens the sign-in page is sent on to the app", async ({ page }) => {
  await page.goto(publicPath("/auth/signin"));
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator("#dashboard-add-widget")).toBeVisible();
});

test("a signed-in visit to the locale root opens the dashboard in that locale without an unlocalized hop", async ({
  page,
  workspace,
}) => {
  test.skip(e2eAppMode() === "demo", "Demo mode signs every visitor in as the shared demo account");
  const errors = collectPageErrors(page);
  const redirects = recordRedirects(page);

  await page.goto(publicPath("/"));

  await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"));
  expect(
    redirects.filter((path) => path === publicPath("/dashboard") || path === appPath(workspace.slug, "/dashboard")),
  ).not.toEqual([]);
  expect(redirects).not.toContain("/dashboard");
  expect(redirects).not.toContain(`/w/${workspace.slug}/dashboard`);
  expect(errors).toEqual([]);
});

test("signing in from a link to a protected page returns to that page", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  const email = await loginEmail(database, workspace.authUserId);
  const password = await seedPassword(database, workspace.authUserId);

  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    await page.goto(companyPath(workspace.companyId, "/automations"));
    await expect(page).toHaveURL(/\/auth\/signin\?callbackURL=/);
    await submitPassword(page, email, password, englishMessages.SignInForm.signInCta);
    await expect(page).toHaveURL(/\/automations/);
    await page.waitForLoadState("domcontentloaded");
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("the welcome mail arrives right after the profile, and signed out its button leads into the workspace", async ({
  browser,
  database,
}, testInfo) => {
  cloudOnly("Only the cloud server of the browser tests keeps the mails it sends");
  const { subject, cta } = englishMessages.TrialWelcome;
  const owner = await openOnboardingAsNewLogin(browser, database, { emailVerified: true, name: "Welcome Owner" });
  await expectHydrated(owner.page.locator("#firstName"));
  await owner.page.locator("#firstName").fill("Ada");
  await owner.page.locator("#lastName").fill("Owner");
  await owner.page.locator("#workspaceName").fill(uniqueWorkspaceName("Welcome Studio"));
  await owner.page.locator("#onboarding-team-size-solo").click();
  await owner.page.locator("#agreeToTerms").click();
  expect(sentEmailsTo(owner.email)).toEqual([]);
  await clickHydrated(owner.page.locator("#onboarding-profile-continue"));
  const firstQuestion = englishMessages.WorkspaceSetup.questions.workWith.label;
  await expect(owner.page.getByRole("heading", { level: 1, name: firstQuestion, exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await owner.context.close();

  await expect.poll(() => sentEmailsTo(owner.email).length, { timeout: 30_000 }).toBe(1);
  const [mail] = sentEmailsTo(owner.email);
  expect(mail.subject).toBe(subject);
  expect(emailText(mail)).toContain(cta);
  const { rows } = await database.query<{ slug: string }>('SELECT slug FROM "Company" WHERE "createdByAuthUserId"=$1', [
    owner.authUserId,
  ]);
  const { slug } = rows[0];
  const link = `${localE2eEnvironment().baseUrl}${appPath(slug, "/dashboard")}`;
  expect(emailLinks(mail)).toContain(link);

  const password = await seedPassword(database, owner.authUserId);
  const unfinished = await anonymous(browser, testInfo);
  try {
    const { page } = unfinished;
    await page.goto(link);
    await submitPassword(page, owner.email, password, englishMessages.SignInForm.signInCta);
    await expect(page).toHaveURL(appUrlPattern(slug, "/onboarding/wizard"));
    await expect(page.getByRole("heading", { level: 1, name: firstQuestion, exact: true })).toBeVisible();
    expect(unfinished.errors).toEqual([]);
  } finally {
    await unfinished.close();
  }

  await database.query(
    'UPDATE "User" SET "onboardingWizardCompletedAt"=NOW(),"onboardingWikiStepCompletedAt"=NOW() WHERE email=$1',
    [owner.email],
  );
  const finished = await anonymous(browser, testInfo);
  try {
    const { page } = finished;
    await page.goto(link);
    await submitPassword(page, owner.email, password, englishMessages.SignInForm.signInCta);
    await expect(page).toHaveURL(appUrlPattern(slug, "/dashboard$"));
    await expect(page.locator("#dashboard-add-widget")).toBeVisible();
    expect(finished.errors).toEqual([]);
  } finally {
    await finished.close();
  }
  expect(sentEmailsTo(owner.email)).toHaveLength(1);
});

test("after signing in on a slow line the sign-in page stays until the app is there", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  const email = await loginEmail(database, workspace.authUserId);
  const password = await seedPassword(database, workspace.authUserId);

  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    await page.goto(publicPath("/auth/signin"));
    const expectOldPageStayed = await leaveOnASlowLine(page, {
      file: "app/[locale]/(public)/auth/actions.ts",
      name: "signInWithEmailAction",
    });
    await submitPassword(page, email, password, englishMessages.SignInForm.signInCta);
    await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"));
    await expectOldPageStayed();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

const WAITING_TABS = [
  {
    waitsWith: "the sign-in form",
    address: () => publicPath("/auth/signin"),
    goesOnTo: "/dashboard$",
    shows: "#dashboard-add-widget",
  },
  {
    waitsWith: "the sign-in form for a protected page",
    address: (companyId: string) => companyPath(companyId, "/automations"),
    goesOnTo: "/automations$",
    shows: "#automations-add",
  },
  {
    waitsWith: "the sign-up form",
    address: () => publicPath("/auth/signup"),
    goesOnTo: "/dashboard$",
    shows: "#dashboard-add-widget",
  },
];

for (const { waitsWith, address, goesOnTo, shows } of WAITING_TABS) {
  test(`a tab that waits with ${waitsWith} moves on once somebody has signed in in another tab`, async ({
    browser,
    database,
    workspace,
  }, testInfo) => {
    test.skip(e2eAppMode() === "demo", "Demo mode has no sign-up and signs every visitor in");
    const email = await loginEmail(database, workspace.authUserId);
    const password = await seedPassword(database, workspace.authUserId);

    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.goto(address(workspace.companyId));
      await expectHydrated(page.locator("#email"));
      const waitsAt = page.url();

      const otherTab = await page.context().newPage();
      await otherTab.goto(publicPath("/auth/signin"));
      await submitPassword(otherTab, email, password, englishMessages.SignInForm.signInCta);
      await expect(otherTab).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$"));
      await otherTab.close();
      expect(page.url()).toBe(waitsAt);

      await switchTabAndReturn(page);

      await expect(page).toHaveURL(appUrlPattern(workspace.slug, goesOnTo));
      await expect(page.locator(shows)).toBeVisible();
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
}

test("the link of a new account takes the waiting sign-up page along, and a form opened after that keeps what is typed", async ({
  browser,
  database,
}, testInfo) => {
  cloudOnly("Only the cloud server of the browser tests keeps the mails it sends");
  const { magicLink, tabs } = englishMessages.AuthMethods;
  const email = `waiting-tab-${randomUUID()}@onboarding.test`;
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const address = page.locator("#email");
    await page.goto(publicPath("/auth/signup"));
    await clickHydrated(page.getByRole("tab", { name: tabs.magicLink, exact: true }));
    await address.fill(email);
    await page.getByRole("button", { name: magicLink.signUpCta, exact: true }).click();
    await expect(page.locator("[data-email-sent]")).toBeVisible();

    const tabFromTheMail = await page.context().newPage();
    await tabFromTheMail.goto(await linkFromMail(email, englishMessages.MagicLinkEmail.subject));
    await expect(tabFromTheMail).toHaveURL(publicUrlPattern("/onboarding$"));
    await switchTabAndReturn(page);
    await expect(page).toHaveURL(publicUrlPattern("/onboarding$"));
    await expect(
      page.getByRole("group", { name: englishMessages.OnboardingChoice.optionsLabel, exact: true }),
    ).toBeVisible();

    const anotherAccount = `another-account-${randomUUID()}@onboarding.test`;
    await page.goto(publicPath("/auth/signin"));
    await clickHydrated(page.getByRole("tab", { name: tabs.password, exact: true }));
    await address.fill(anotherAccount);
    await switchTabAndReturn(page);
    await page.locator("#password").fill(strongPassword());
    await page.getByRole("button", { name: englishMessages.SignInForm.signInCta, exact: true }).click();
    await expect(page.getByText(englishMessages.Common.errors.invalidCredentials, { exact: true })).toBeVisible();
    await expect(address).toHaveValue(anotherAccount);
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
    await database.query('DELETE FROM "AuthUser" WHERE email=$1', [email]);
  }
});

test("on a phone in German the sign-in page names a mistake, and the link from the mail signs in once", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  cloudOnly("Only the cloud server of the browser tests keeps the mails it sends");
  const email = await loginEmail(database, workspace.authUserId);
  const { magicLink, tabs } = germanMessages.AuthMethods;
  const visitor = await openSignInOnPhone(browser, testInfo, database, { userId: workspace.userId, locale: "de" });
  try {
    const { page } = visitor;
    const methods = page.getByRole("tab", { name: tabs.magicLink, exact: true });
    await clickHydrated(methods);
    const address = page.locator("#email");
    const send = page.getByRole("button", { name: magicLink.signInCta, exact: true });
    await send.click();
    await expect(address).toHaveAttribute("aria-invalid", "true");
    await expect(address).toHaveAccessibleDescription(germanMessages.Common.errors.invalidEmail);
    await expect(page.locator("#email-error")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("sign-in-mistake-de.png") });

    await page.getByRole("tab", { name: tabs.password, exact: true }).click();
    await expect(send).toHaveCount(0);
    await submitPassword(page, email, strongPassword(), germanMessages.SignInForm.signInCta);
    await expect(page.getByText(germanMessages.Common.errors.invalidCredentials, { exact: true })).toBeVisible();
    await expect(send).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("sign-in-link-instead-de.png") });
    await send.click();
    await expect(methods).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-email-sent]")).toContainText(magicLink.sentBody.replace("{email}", email));
    await expect(methods).toBeFocused();

    const link = await linkFromMail(email, germanMessages.MagicLinkEmail.subject);
    await page.goto(link);
    await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$", "de"));
    await expect(page.locator("#dashboard-add-widget")).toBeVisible();

    await endSession(page);
    await page.goto(link);
    await expect(page).toHaveURL(publicUrlPattern("/auth/signin$", "de"));
    await expect(page.getByText(germanMessages.AuthSocialErrors.magicLinkInvalid, { exact: true })).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("on a phone in Polish a new password set from the mail signs in, and the page of the used link says so", async ({
  browser,
  database,
  workspace,
}, testInfo) => {
  cloudOnly("Only the cloud server of the browser tests keeps the mails it sends");
  const email = await loginEmail(database, workspace.authUserId);
  await seedPassword(database, workspace.authUserId);
  const newPassword = strongPassword();
  const visitor = await openSignInOnPhone(browser, testInfo, database, { userId: workspace.userId, locale: "pl" });
  try {
    const { page } = visitor;
    await submitPassword(page, email, newPassword, polishMessages.SignInForm.signInCta);
    await expect(page.getByText(polishMessages.Common.errors.invalidCredentials, { exact: true })).toBeVisible();

    await page.getByRole("link", { name: polishMessages.SignInForm.forgotPassword, exact: true }).click();
    await expect(page).toHaveURL(publicUrlPattern("/auth/forgot-password$", "pl"));
    await expectHydrated(page.locator("#email"));
    await page.locator("#email").fill(email);
    await expect(
      page.locator('[data-reveal-state="open"]').filter({ has: page.locator("#confirmEmail") }),
    ).toBeVisible();
    await page.locator("#confirmEmail").fill(email);
    await page.getByRole("button", { name: polishMessages.ForgotPasswordForm.sendCta, exact: true }).click();
    await expect(page.locator("[data-email-sent]")).toBeVisible();

    await page.goto(await linkFromMail(email, polishMessages.ResetPassword.subject));
    await expect(page).toHaveURL(publicUrlPattern("/auth/reset-password\\?token=", "pl"));
    const resetPage = page.url();
    const setPassword = async () => {
      await expectHydrated(page.locator("#password"));
      await page.locator("#password").fill(newPassword);
      await page.locator("#confirmPassword").fill(newPassword);
      await page.getByRole("button", { name: polishMessages.Common.actions.reset, exact: true }).click();
    };
    await setPassword();
    await expect(page).toHaveURL(/\/auth\/signin$/);
    await submitPassword(page, email, newPassword, polishMessages.SignInForm.signInCta);
    await expect(page).toHaveURL(appUrlPattern(workspace.slug, "/dashboard$", "pl"));
    await expect(page.locator("#dashboard-add-widget")).toBeVisible();

    await endSession(page);
    await page.goto(resetPage);
    await setPassword();
    await expect(page).toHaveURL(/\/auth\/forgot-password\?info=RESET_LINK_INVALID$/);
    await expect(page.getByText(polishMessages.ForgotPasswordForm.resetLinkInvalid, { exact: true })).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});
