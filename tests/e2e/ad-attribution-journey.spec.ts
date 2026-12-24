import { createHmac, randomBytes, randomUUID } from "node:crypto";

import type { Browser, BrowserContext, Cookie, Page } from "@playwright/test";
import type { Client } from "pg";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import { publicPath, publicUrlPattern } from "./app-paths";
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { changeProviderSubscription, deliverSubscriptionWebhook, startProviderSubscription } from "./lemonsqueezy";
import { localE2eEnvironment } from "./local-environment";
import { submitSignUpForm } from "./sign-up-form";
import { switchTabAndReturn } from "./tabs";
import { removeBrowserWorkspace } from "./workspace";
import { clickHydrated, expectHydrated } from "./workspace-switching";

cloudOnly("Ad click attribution exists in the managed cloud only");

const COOKIE = "cm_ad_attribution";
const LANDING = "/en/about";
const MARKETING_LANDING = "/de/features/simple-crm";
const SIGNUP_CAMPAIGN = {
  source: "google",
  medium: "cpc",
  campaign: "de-company-k1",
  content: "crm-outlook",
  term: "crm outlook",
};
const consent = englishMessages.AcquisitionConsent;

type StoredCookie = {
  consent: { advertising: boolean; noticeVersion: string };
  clicks: Array<{ provider: string; kind: string; value: string }>;
};

type Visitor = { context: BrowserContext; page: Page; authUserId: string; email: string };

function verifiedCookiePayload(cookie: Cookie): StoredCookie {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error("A local authentication secret is required");
  const [payload, signature] = cookie.value.split(".");
  const expected = createHmac("sha256", `ad-attribution:v1:${secret}`).update(payload).digest("hex");
  expect(signature).toBe(expected);
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as StoredCookie;
}

async function attributionCookie(context: BrowserContext) {
  return (await context.cookies()).find((cookie) => cookie.name === COOKIE) ?? null;
}

async function openVisitor(browser: Browser): Promise<Visitor> {
  const { baseUrl } = localE2eEnvironment();
  const context = await browser.newContext({ baseURL: baseUrl });
  await context.route(
    (url) => !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol),
    (route) => route.abort("blockedbyclient"),
  );
  return {
    context,
    page: await context.newPage(),
    authUserId: randomUUID(),
    email: `ad-visitor-${randomUUID()}@example.test`,
  };
}

async function land(visitor: Visitor, search: string) {
  await visitor.page.goto(`${LANDING}${search}`);
  await expectHydrated(visitor.page.getByRole("button", { name: "Privacy choices", exact: true }).first());
}

async function signUp(database: Client, visitor: Visitor, workspaceName: string) {
  await database.query(
    'INSERT INTO "AuthUser" (id,"companyId",email,name,"emailVerified","signupCampaign","updatedAt") VALUES ($1,NULL,$2,\'Ada Visitor\',true,$3,NOW())',
    [visitor.authUserId, visitor.email, JSON.stringify(SIGNUP_CAMPAIGN)],
  );
  return createWorkspace(database, visitor, workspaceName);
}

async function createWorkspace(database: Client, visitor: Visitor, workspaceName: string) {
  const { baseUrl } = localE2eEnvironment();
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("A local authentication secret is required");
  const token = randomBytes(32).toString("hex");
  await database.query(
    'INSERT INTO "AuthSession" (id,token,"userId","expiresAt","createdAt","updatedAt") VALUES ($1,$2,$3,NOW()+interval \'1 hour\',NOW(),NOW())',
    [randomUUID(), token, visitor.authUserId],
  );
  await visitor.context.addCookies([
    {
      name: "app.session_token",
      value: encodeURIComponent(`${token}.${createHmac("sha256", secret).update(token).digest("base64")}`),
      url: baseUrl,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = visitor.page;
  // A choice in the bar refreshes the page once more. A browser that is stopped in the middle of it loads that page again
  // and gives up the way to this one.
  await expect(async () => {
    await page.goto(publicPath("/onboarding"));
  }).toPass();
  const choices = page.getByRole("group", { name: englishMessages.OnboardingChoice.optionsLabel, exact: true });
  await clickHydrated(
    choices.getByRole("button", { name: new RegExp(`^${englishMessages.OnboardingChoice.create.title}`) }),
  );
  await expect(page).toHaveURL(publicUrlPattern("/onboarding/wizard(?:\\?intent=[\\w.-]+)?$"));
  await expectHydrated(page.locator("#firstName"));
  await page.locator("#firstName").fill("Ada");
  await page.locator("#lastName").fill("Visitor");
  await page.locator("#workspaceName").fill(workspaceName);
  await page.locator("#agreeToTerms").click();
  await clickHydrated(page.getByRole("button", { name: englishMessages.OnboardingWizard.continue, exact: true }));
  await expect(page.locator("#onboarding-team-size-error")).toHaveText(
    englishMessages.OnboardingWizard.profile.teamSize.required,
  );
  await page.locator("#onboarding-team-size-small").click();
  await expect(page.locator("#onboarding-team-size-error")).toHaveCount(0);
  await clickHydrated(page.getByRole("button", { name: englishMessages.OnboardingWizard.continue, exact: true }));
  await expect
    .poll(async () => {
      const { rows } = await database.query<{ teamSize: string | null; signupCampaign: unknown }>(
        'SELECT "teamSize","signupCampaign" FROM "Company" WHERE "createdByAuthUserId"=$1',
        [visitor.authUserId],
      );
      return rows;
    })
    .toEqual([{ teamSize: "small", signupCampaign: SIGNUP_CAMPAIGN }]);
  const pending = await database.query<{ signupCampaign: string | null }>(
    'SELECT "signupCampaign" FROM "AuthUser" WHERE id=$1',
    [visitor.authUserId],
  );
  expect(pending.rows).toEqual([{ signupCampaign: null }]);
  await expect
    .poll(async () => {
      const { rows } = await database.query<{ id: string }>('SELECT id FROM "Company" WHERE "createdByAuthUserId"=$1', [
        visitor.authUserId,
      ]);
      return rows.map((row) => row.id);
    })
    .toHaveLength(1);
  const { rows } = await database.query<{ id: string }>('SELECT id FROM "Company" WHERE "createdByAuthUserId"=$1', [
    visitor.authUserId,
  ]);
  return rows[0].id;
}

async function attributionRows(database: Client, companyId: string) {
  const { rows } = await database.query<{ provider: string; identifierKind: string; identifierValue: string }>(
    'SELECT provider,"identifierKind","identifierValue" FROM "AdAttribution" WHERE "companyId"=$1 ORDER BY provider',
    [companyId],
  );
  return rows;
}

async function conversionTypes(database: Client, companyId: string) {
  const { rows } = await database.query<{ type: string }>(
    'SELECT type::text FROM "ConversionEvent" WHERE "companyId"=$1 ORDER BY type::text',
    [companyId],
  );
  return rows.map((row) => row.type);
}

async function closeVisitor(database: Client, visitor: Visitor, companyId: string | null) {
  await visitor.context.close();
  await removeBrowserWorkspace(database, { companyId: companyId ?? randomUUID(), authUserId: visitor.authUserId });
}

test("a consented Google click reaches the signup and the first payment once, and the export lists both", async ({
  browser,
  page,
  request,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const gclid = `Cj0KE2E_${randomUUID().replaceAll("-", "")}`;
  const visitor = await openVisitor(browser);
  const errors = collectPageErrors(visitor.page);
  let companyId: string | null = null;
  try {
    await test.step("the landing with exactly one gclid opens the card and stores nothing yet", async () => {
      await land(visitor, `?gclid=${gclid}`);
      const card = visitor.page.getByTestId("ad-attribution-consent-card");
      await expect(card).toBeVisible();
      await expect(card.getByRole("heading", { name: consent.title, exact: true })).toBeVisible();
      await expect(card).toContainText("Google");
      expect(await attributionCookie(visitor.context)).toBeNull();
    });

    await test.step("Allow sets the signed, HTTP-only cookie with the click and cleans the URL", async () => {
      const card = visitor.page.getByTestId("ad-attribution-consent-card");
      await clickHydrated(card.getByRole("button", { name: consent.allowAttribution, exact: true }));
      await expect(card).not.toBeVisible();
      await expect.poll(() => new URL(visitor.page.url()).search).toBe("");
      const cookie = await attributionCookie(visitor.context);
      expect(cookie).not.toBeNull();
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
      const stored = verifiedCookiePayload(cookie as Cookie);
      expect(stored.consent.advertising).toBe(true);
      expect(stored.clicks).toEqual([expect.objectContaining({ provider: "google_ads", kind: "gclid", value: gclid })]);
    });

    await test.step("a new-workspace registration writes the attribution row and the signup conversion", async () => {
      companyId = await signUp(database, visitor, `Ad Journey ${randomUUID().slice(0, 8)}`);
      await expect.poll(() => attributionRows(database, companyId as string)).toEqual([
        { provider: "google_ads", identifierKind: "gclid", identifierValue: gclid },
      ]);
      expect(await conversionTypes(database, companyId)).toEqual(["signup"]);
      await expect.poll(async () => {
        const cookie = await attributionCookie(visitor.context);
        return cookie ? verifiedCookiePayload(cookie).clicks : null;
      }).toEqual([]);
      const cleared = verifiedCookiePayload((await attributionCookie(visitor.context)) as Cookie);
      expect(cleared.consent.advertising).toBe(true);
      expect(cleared.clicks).toEqual([]);
    });

    await test.step("the subscription that makes the workspace paying writes the paid conversion once", async () => {
      const owner = companyId as string;
      await database.query(
        'UPDATE "Subscription" SET status=\'expired\',"trialEndDate"=NULL,"currentPeriodEnd"=NULL WHERE "companyId"=$1',
        [owner],
      );
      const paid = startProviderSubscription(owner, "business", 1, { name: "Ada Visitor", email: visitor.email });
      await deliverSubscriptionWebhook(request, "subscription_updated", changeProviderSubscription(paid.id, {}));
      await expect
        .poll(async () => {
          const { rows } = await database.query<{ status: string }>(
            'SELECT status::text FROM "Subscription" WHERE "companyId"=$1',
            [owner],
          );
          return rows[0]?.status;
        })
        .toBe("active");
      const { rows: before } = await database.query<{ occurredAt: Date }>(
        'SELECT "occurredAt" FROM "ConversionEvent" WHERE "companyId"=$1 AND type=\'paid\'',
        [owner],
      );
      expect(before).toHaveLength(1);
      for (const event of ["subscription_created", "subscription_updated", "subscription_created"] as const)
        await deliverSubscriptionWebhook(request, event, paid);
      const { rows: after } = await database.query<{ occurredAt: Date }>(
        'SELECT "occurredAt" FROM "ConversionEvent" WHERE "companyId"=$1 AND type=\'paid\'',
        [owner],
      );
      expect(after).toEqual(before);
      expect(await conversionTypes(database, owner)).toEqual(["paid", "signup"]);
    });

    await test.step("the operator export lists the signup and the paid row for the gclid", async () => {
      await database.query('UPDATE "AuthUser" SET "isPlatformOperator"=true WHERE id=$1', [workspace.authUserId]);
      await page.goto(publicPath("/operator/overview"));
      const generate = page.getByRole("button", { name: "Generate conversion export", exact: true });
      await clickHydrated(generate);
      const download = page.getByRole("link", { name: "Google Ads CSV", exact: true });
      await expect(download).toBeVisible();
      const href = (await download.getAttribute("href")) as string;
      const csv = decodeURIComponent(href.replace(/^data:text\/csv;charset=utf-8,/, "")).split("\n");
      expect(csv[0]).toBe("Parameters:TimeZone=+0000");
      const mine = csv.filter((line) => line.startsWith(`${gclid},`));
      expect(mine.map((line) => line.split(",")[1]).sort()).toEqual(["Customermates paid", "Customermates signup"]);
      for (const line of mine) expect(line).toMatch(/,[0-9a-f]{32},Granted,Denied$/);
    });
    expect(errors).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, companyId);
  }
});

test("a consented click on a marketing page keeps its campaign and landing page through a client-side move to the signup", async ({
  browser,
  database,
}) => {
  test.setTimeout(240_000);
  const gclid = `Cj0KNAV_${randomUUID().replaceAll("-", "")}`;
  const utm: [string, string][] = Object.entries(SIGNUP_CAMPAIGN).map(([key, value]) => [`utm_${key}`, value]);
  const password = "Ad-Visitor-Passw0rd!26";
  const visitor = await openVisitor(browser);
  await visitor.page.setViewportSize({ width: 1440, height: 900 });
  const errors = collectPageErrors(visitor.page);
  let companyId: string | null = null;
  try {
    await test.step("the marketing page asks for consent and keeps the utm values after Allow", async () => {
      await visitor.page.goto(`${MARKETING_LANDING}?${new URLSearchParams([...utm, ["gclid", gclid]]).toString()}`);
      const card = visitor.page.getByTestId("ad-attribution-consent-card");
      await expect(card).toBeVisible();
      const decided = visitor.page.waitForResponse(
        (response) =>
          response.request().method() === "POST" && new URL(response.url()).pathname === MARKETING_LANDING,
        { timeout: 60_000 },
      );
      await clickHydrated(
        card.getByRole("button", { name: germanMessages.AcquisitionConsent.allowAttribution, exact: true }),
      );
      expect((await decided).status()).toBe(200);
      await expect(card).not.toBeVisible();
      await expect
        .poll(async () => {
          const cookie = await attributionCookie(visitor.context);
          return cookie ? verifiedCookiePayload(cookie).clicks : null;
        })
        .toEqual([expect.objectContaining({ provider: "google_ads", kind: "gclid", value: gclid })]);
      const url = new URL(visitor.page.url());
      for (const [key, value] of utm) expect(url.searchParams.get(key)).toBe(value);
    });

    await test.step("the trial link in the navigation opens the signup client-side with campaign and landing page", async () => {
      const documentLoads: string[] = [];
      visitor.page.on("request", (request) => {
        if (request.isNavigationRequest() && request.frame() === visitor.page.mainFrame())
          documentLoads.push(request.url());
      });
      const trial = visitor.page.locator("[data-public-scrollport] > header [data-public-nav-trial]");
      await expectHydrated(trial);
      await clickHydrated(trial);
      await expect(visitor.page).toHaveURL(/\/de\/auth\/signup\?/);
      const url = new URL(visitor.page.url());
      for (const [key, value] of utm) expect(url.searchParams.get(key)).toBe(value);
      expect(url.searchParams.get("from")).toBe(MARKETING_LANDING);
      expect(documentLoads).toEqual([]);
    });

    await test.step("the email signup stores the campaign and the landing page on the account", async () => {
      await submitSignUpForm(visitor.page, {
        email: visitor.email,
        password,
        cta: germanMessages.SignUpForm.signUpCta,
      });
      await expect
        .poll(async () => {
          const { rows } = await database.query<{ signupCampaign: string | null; signupLastPage: string | null }>(
            'SELECT "signupCampaign","signupLastPage" FROM "AuthUser" WHERE email=$1',
            [visitor.email],
          );
          return rows[0] ?? null;
        })
        .toEqual({ signupCampaign: JSON.stringify(SIGNUP_CAMPAIGN), signupLastPage: MARKETING_LANDING });
      const { rows } = await database.query<{ id: string }>('SELECT id FROM "AuthUser" WHERE email=$1', [
        visitor.email,
      ]);
      visitor.authUserId = rows[0].id;
      await database.query('UPDATE "AuthUser" SET "emailVerified"=true WHERE id=$1', [visitor.authUserId]);
    });

    await test.step("the new workspace stores the campaign, the landing page and the attribution row", async () => {
      companyId = await createWorkspace(database, visitor, `Ad Navigation ${randomUUID().slice(0, 8)}`);
      const { rows } = await database.query<{ signupLastPage: string | null }>(
        'SELECT "signupLastPage" FROM "Company" WHERE id=$1',
        [companyId],
      );
      expect(rows).toEqual([{ signupLastPage: MARKETING_LANDING }]);
      await expect.poll(() => attributionRows(database, companyId as string)).toEqual([
        { provider: "google_ads", identifierKind: "gclid", identifierValue: gclid },
      ]);
    });
    expect(errors).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, companyId);
  }
});

test("the campaign of an ad visit survives Pricing, a language change and the sign-in page on the way to the signup", async ({
  browser,
  database,
}) => {
  test.setTimeout(240_000);
  const utm: [string, string][] = Object.entries(SIGNUP_CAMPAIGN).map(([key, value]) => [`utm_${key}`, value]);
  const landing = `${MARKETING_LANDING}?${new URLSearchParams(utm).toString()}`;
  const visitor = await openVisitor(browser);
  const { page } = visitor;
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = collectPageErrors(page);
  const header = page.locator("[data-public-scrollport] > header");
  const campaign = () => utm.map(([key]) => [key, new URL(page.url()).searchParams.get(key)]);
  try {
    await test.step("Pricing opens without the campaign in its address and its trial link still carries it", async () => {
      await page.goto(landing);
      await clickHydrated(header.locator('a[href="/de/pricing"]'));
      await expect(page).toHaveURL(/\/de\/pricing$/);
      await clickHydrated(header.locator("[data-public-nav-trial]"));
      await expect(page).toHaveURL(/\/de\/auth\/signup\?/);
      expect(campaign()).toEqual(utm);
      expect(new URL(page.url()).searchParams.get("from")).toBe("/de/pricing");
    });

    await test.step("the language menu takes the campaign to the English page", async () => {
      await page.goto(landing);
      const languages = header.locator("details").filter({ has: page.locator('a[hreflang="en"]') });
      await clickHydrated(languages.locator("summary"));
      const english = languages.locator('a[hreflang="en"]');
      await expect(english).toBeVisible();
      await clickHydrated(english);
      await expect(page).toHaveURL(/\/en\/features\/simple-crm\?/);
      expect(campaign()).toEqual(utm);
    });

    await test.step("the sign-in page takes it to the signup, which stores it on the account", async () => {
      await clickHydrated(header.locator('[data-public-nav-actions] a[href="/en/auth/signin"]'));
      await expect(page).toHaveURL(/\/en\/auth\/signin\?/);
      expect(campaign()).toEqual(utm);
      await clickHydrated(page.locator('main a[href^="/en/auth/signup?"]'));
      await expect(page).toHaveURL(/\/en\/auth\/signup\?/);
      await clickHydrated(page.locator('main a[href^="/en/auth/signin?"]'));
      await expect(page).toHaveURL(/\/en\/auth\/signin\?/);
      await clickHydrated(page.locator('main a[href^="/en/auth/signup?"]'));
      await expect(page).toHaveURL(/\/en\/auth\/signup\?/);
      expect(campaign()).toEqual(utm);
      await expectHydrated(page.locator("#email"));
      // Coming back to this tab must not turn the signup page itself into the page the visitor came from.
      await switchTabAndReturn(page);
      await submitSignUpForm(page, {
        email: visitor.email,
        password: "Ad-Visitor-Passw0rd!26",
        cta: englishMessages.SignUpForm.signUpCta,
      });
      await expect
        .poll(async () => {
          const { rows } = await database.query<{
            id: string;
            signupCampaign: string | null;
            signupLastPage: string | null;
          }>('SELECT id,"signupCampaign","signupLastPage" FROM "AuthUser" WHERE email=$1', [visitor.email]);
          visitor.authUserId = rows[0]?.id ?? visitor.authUserId;
          return rows[0] && { campaign: rows[0].signupCampaign, lastPage: rows[0].signupLastPage };
        })
        .toEqual({ campaign: JSON.stringify(SIGNUP_CAMPAIGN), lastPage: "/en/auth/signin" });
    });
    expect(errors).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, null);
  }
});

test("No thanks keeps only the preference and the registration writes no attribution", async ({
  browser,
  database,
}) => {
  test.setTimeout(180_000);
  const gclid = `Cj0KNO_${randomUUID().replaceAll("-", "")}`;
  const visitor = await openVisitor(browser);
  let companyId: string | null = null;
  try {
    await land(visitor, `?gclid=${gclid}`);
    const card = visitor.page.getByTestId("ad-attribution-consent-card");
    await expect(card).toBeVisible();
    await clickHydrated(card.getByRole("button", { name: consent.necessaryOnly, exact: true }));
    await expect(card).not.toBeVisible();
    await expect.poll(() => new URL(visitor.page.url()).search).toBe("");
    const stored = verifiedCookiePayload((await attributionCookie(visitor.context)) as Cookie);
    expect(stored.consent.advertising).toBe(false);
    expect(stored.clicks).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain(gclid);

    companyId = await signUp(database, visitor, `Ad Refusal ${randomUUID().slice(0, 8)}`);
    expect(await attributionRows(database, companyId)).toEqual([]);
    expect(await conversionTypes(database, companyId)).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, companyId);
  }
});

test("a Google landing with gclid and gbraid opens the card and Allow keeps only the gclid", async ({ browser, database }) => {
  test.setTimeout(180_000);
  const gclid = `Cj0KCQiA_${randomUUID().replaceAll("-", "")}_BwE`;
  const visitor = await openVisitor(browser);
  const errors = collectPageErrors(visitor.page);
  try {
    await land(
      visitor,
      `?gad_source=1&gad_campaignid=23456789012&gbraid=0AAAAAo-${randomUUID().slice(0, 12)}&gclid=${gclid}`,
    );
    const card = visitor.page.getByTestId("ad-attribution-consent-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Google");
    expect(await attributionCookie(visitor.context)).toBeNull();
    await expect
      .poll(() => {
        const params = new URL(visitor.page.url()).searchParams;
        return { gclid: params.get("gclid"), gbraid: params.has("gbraid") };
      })
      .toEqual({ gclid, gbraid: false });

    await clickHydrated(card.getByRole("button", { name: consent.allowAttribution, exact: true }));
    await expect(card).not.toBeVisible();
    const cookie = await attributionCookie(visitor.context);
    expect(cookie).not.toBeNull();
    expect(verifiedCookiePayload(cookie as Cookie).clicks).toEqual([
      expect.objectContaining({ provider: "google_ads", kind: "gclid", value: gclid }),
    ]);
    expect(errors).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, null);
  }
});

test("a consented Google landing with only a wbraid is attributed to the signup and the export marks it for the upload", async ({
  browser,
  page,
  database,
  workspace,
}) => {
  test.setTimeout(240_000);
  const wbraid = `0AAAAAo-${randomUUID().replaceAll("-", "")}`;
  const visitor = await openVisitor(browser);
  const errors = collectPageErrors(visitor.page);
  let companyId: string | null = null;
  try {
    await test.step("the landing with only a wbraid opens the card and Allow keeps the wbraid", async () => {
      await land(visitor, `?gad_source=1&wbraid=${wbraid}`);
      const card = visitor.page.getByTestId("ad-attribution-consent-card");
      await expect(card).toBeVisible();
      await expect(card).toContainText("Google");
      await clickHydrated(card.getByRole("button", { name: consent.allowAttribution, exact: true }));
      await expect(card).not.toBeVisible();
      const cookie = await attributionCookie(visitor.context);
      expect(verifiedCookiePayload(cookie as Cookie).clicks).toEqual([
        expect.objectContaining({ provider: "google_ads", kind: "wbraid", value: wbraid }),
      ]);
    });

    await test.step("the new workspace keeps the wbraid and writes the signup conversion", async () => {
      companyId = await signUp(database, visitor, `Ad wbraid ${randomUUID().slice(0, 8)}`);
      await expect.poll(() => attributionRows(database, companyId as string)).toEqual([
        { provider: "google_ads", identifierKind: "wbraid", identifierValue: wbraid },
      ]);
      expect(await conversionTypes(database, companyId)).toEqual(["signup"]);
    });

    await test.step("the operator export counts it outside the CSV and points to the upload", async () => {
      await database.query('UPDATE "AuthUser" SET "isPlatformOperator"=true WHERE id=$1', [workspace.authUserId]);
      await page.goto(publicPath("/operator/overview"));
      await clickHydrated(page.getByRole("button", { name: "Generate conversion export", exact: true }));
      const download = page.getByRole("link", { name: "Google Ads CSV", exact: true });
      await expect(download).toBeVisible();
      const href = (await download.getAttribute("href")) as string;
      expect(decodeURIComponent(href)).not.toContain(wbraid);
      await expect(page.getByText(/^Google conversions left out of this file: \d+\./)).toContainText(
        "“Send to Google Ads” reports them.",
      );
    });
    expect(errors).toEqual([]);
  } finally {
    await closeVisitor(database, visitor, companyId);
  }
});

test("a landing with click identifiers of two platforms opens no card, sets no cookie and writes nothing", async ({
  browser,
  database,
}) => {
  test.setTimeout(180_000);
  const visitor = await openVisitor(browser);
  let companyId: string | null = null;
  try {
    const consentReads = visitor.page.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().includes(LANDING),
    );
    await land(visitor, `?gclid=Cj0KTWO_${randomUUID().slice(0, 8)}&oppref=opaque-${randomUUID().slice(0, 8)}`);
    await consentReads;
    await visitor.page.waitForTimeout(1_000);
    await expect(visitor.page.getByTestId("ad-attribution-consent-card")).toHaveCount(0);
    expect(await attributionCookie(visitor.context)).toBeNull();

    companyId = await signUp(database, visitor, `Ad Two Ids ${randomUUID().slice(0, 8)}`);
    expect(await attributionRows(database, companyId)).toEqual([]);
    expect(await conversionTypes(database, companyId)).toEqual([]);
    expect(await attributionCookie(visitor.context)).toBeNull();
  } finally {
    await closeVisitor(database, visitor, companyId);
  }
});
