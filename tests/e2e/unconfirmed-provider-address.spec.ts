import { randomInt } from "node:crypto";

import type { Page } from "@playwright/test";
import type { Client } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { publicPath, publicUrlPattern } from "./app-paths";
import { expect, test } from "./fixtures";
import { invokesServerAction, serverActionIds } from "./server-actions";
import { routeSocialProvider } from "./social-sign-in";
import { anonymous } from "./view-sharing-helpers";
import { createBrowserWorkspace, removeBrowserWorkspace } from "./workspace";
import { loginEmail } from "./workspace-membership";
import { clickHydrated, e2eAppMode } from "./workspace-switching";

const { AuthMethods, AuthSocialErrors, SignInForm } = englishMessages;

async function createMemberWithoutLogin(database: Client) {
  const workspace = await createBrowserWorkspace(database, "Hoffmann Consulting");
  const email = await loginEmail(database, workspace);
  await database.query('DELETE FROM "AuthUser" WHERE id=$1', [workspace.authUserId]);
  return { workspace, email };
}

async function signInWithUnconfirmedAddress(page: Page, email: string) {
  const microsoft = await routeSocialProvider(page, "microsoft");
  microsoft.signInAs({ sub: String(randomInt(100_000_000, 999_999_999)), email, name: "Lea Brandt", emailVerified: false });
  await page.goto(publicPath("/auth/signin"));
  await clickHydrated(page.getByRole("tab", { name: AuthMethods.tabs.sso, exact: true }));
  const label = SignInForm.buttonLabel.replace("{provider}", "Microsoft");
  await clickHydrated(page.getByRole("button", { name: label, exact: true }));
  await expect.poll(() => microsoft.authorizations.length).toBe(1);
}

/** The server of the browser tests has a mail provider, so its answer to the sign-in page is changed on the way. */
async function answerAsServerWithoutMail(page: Page) {
  const ids = serverActionIds("app/[locale]/(entry)/auth/signin/actions.ts", "resolveSignInEntryAction");
  await page.route("**/*", async (route) => {
    if (!invokesServerAction(route.request(), ids)) return route.fallback();
    const response = await route.fetch();
    const answer = await response.text();
    expect(answer).toContain('"sendsEmail":true');
    await route.fulfill({ response, body: answer.replace('"sendsEmail":true', '"sendsEmail":false') });
  });
}

const SERVERS = [
  { server: "with mail to a magic link", mail: true, message: AuthSocialErrors.addressNotConfirmed },
  { server: "without mail to a password", mail: false, message: AuthSocialErrors.addressNotConfirmedServerLog },
];

for (const { server, mail, message } of SERVERS) {
  test(`a member whose provider does not confirm the address is led on a server ${server}`, async ({
    browser,
    database,
  }, testInfo) => {
    test.skip(e2eAppMode() === "demo", "Demo mode signs every visitor in as the shared demo account");
    test.skip(!mail && e2eAppMode() !== "self-hosted", "Only a self-hosted server runs without mail");
    const { workspace, email } = await createMemberWithoutLogin(database);
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      if (!mail) await answerAsServerWithoutMail(page);
      await signInWithUnconfirmedAddress(page, email);

      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(page).toHaveURL(publicUrlPattern("/auth/signin$"));
      await expect(page.getByRole("tab", { name: AuthMethods.tabs.magicLink, exact: true })).toHaveCount(mail ? 1 : 0);
      const logins = await database.query('SELECT id FROM "AuthUser" WHERE email=$1', [email]);
      expect(logins.rows).toEqual([]);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
      await removeBrowserWorkspace(database, workspace);
    }
  });
}
