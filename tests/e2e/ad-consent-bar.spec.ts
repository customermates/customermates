import { randomUUID } from "node:crypto";

import type { Browser, Page, Request, TestInfo, ViewportSize } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import { revealConsentBar, scrollPublicPage } from "./consent-bar";
import { cloudOnly, collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { clickHydrated, expectHydrated } from "./workspace-switching";

// Every page a Google Search ad sends visitors to. The consent bar a gclid opens must never cover
// the hero (heading, subline, price, main button), on a phone or on a computer, and the main button
// must work before the visitor chooses.
const AD_PAGES = [
  "/de/lp/crm-system",
  "/de/lp/crm-software",
  "/de/lp/vertrieb",
  "/de/lp/angebote-nachfassen",
  "/de/lp/statt-excel",
  "/de/lp/kundendatenbank",
  "/de/lp/crm-deutschland",
  "/de/lp/preise",
  "/de/features/claude-linkedin",
  "/en/features/claude-linkedin",
  "/de/features/claude-crm",
  "/en/features/claude-crm",
] as const;

// 390 x 844 is the phone the ads review measured; 390 x 664 is what Safari on that phone shows
// with its toolbars, so the hero alone can fill the screen.
const PHONES = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
] as const;

// The landing pages of the running Google Search campaigns.
const RUNNING_PAGES = [
  "/de/features/claude-linkedin",
  "/en/features/claude-linkedin",
  "/de/features/claude-crm",
  "/en/features/claude-crm",
  "/de/lp/statt-excel",
] as const;

// Pages with a main button that a visitor of an ad reaches next, or where another ad could lead.
const NEXT_PAGES = ["/de/pricing", "/de"] as const;

// Main buttons that lie far below the first screen and carry no mark of their own.
const BUTTONS_FURTHER_DOWN = [
  {
    name: "the offer in an article",
    path: "/de/blog/outlook-crm-integration",
    button: "[data-article-offer] .mk-button-primary",
  },
  { name: "the button of a plan", path: "/de/pricing", button: "[data-pricing-featured] .mk-button-primary" },
] as const;

// A 14 inch notebook with room under the hero, and a small one whose browser window the hero fills.
const COMPUTERS = [
  { width: 1440, height: 900 },
  { width: 1366, height: 650 },
] as const;

const SCHEMES = ["light", "dark"] as const;

type BarState = { open: boolean; visible: boolean; covers: string[]; barTop: number | null; catchesTaps: boolean };

function barState(page: Page): Promise<BarState> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-testid="ad-attribution-consent-card"]');
    if (!bar) return { open: false, visible: false, covers: [], barTop: null, catchesTaps: false };
    const box = bar.getBoundingClientRect();
    const style = getComputedStyle(bar);
    const visible = style.visibility === "visible" && Number(style.opacity) > 0 && box.height > 0;
    const catchesTaps =
      !visible &&
      [0.2, 0.5, 0.8].some((share) =>
        Boolean(
          document
            .elementFromPoint(window.innerWidth * share, window.innerHeight - 40)
            ?.closest("[data-radix-popper-content-wrapper]"),
        ),
      );
    const covers = visible
      ? [
          ...document.querySelectorAll<HTMLElement>(
            '[data-consent-keep-clear] *, .mk-button-primary, form button[type="submit"]',
          ),
        ]
          .filter((element) => {
            const area = element.getBoundingClientRect();
            return area.height > 0 && area.width > 0 && area.bottom > box.top && area.top < box.bottom;
          })
          .map((element) => `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 40)}"`)
          .slice(0, 5)
      : [];
    return { open: true, visible, covers, barTop: Math.round(box.top), catchesTaps };
  });
}

// The bar measures once per painted frame, and a loaded machine can take a second to paint one.
async function settledBar(page: Page): Promise<BarState> {
  let state: BarState | null = null;
  await expect
    .poll(async () => {
      const previous = state;
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      state = await barState(page);
      return previous !== null && JSON.stringify(previous) === JSON.stringify(state);
    })
    .toBe(true);
  return state as unknown as BarState;
}

// On a computer the sign-up page frames the public demo, which only customermates.com may frame.
async function openVisitor(browser: Browser, viewport: ViewportSize) {
  const { baseUrl } = localE2eEnvironment();
  const context = await browser.newContext({ baseURL: baseUrl, reducedMotion: "reduce", viewport });
  await context.route(
    (url) => !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol),
    (route) => route.abort("blockedbyclient"),
  );
  return context;
}

function heroSignup(page: Page) {
  return page.locator('main .mk-button-primary[href*="/auth/signup"]').first();
}

async function attach(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test.describe("ad consent bar", () => {
  cloudOnly("The ad consent card exists in the managed cloud only");

  for (const path of AD_PAGES) {
    test(`${path} keeps the hero clear and the main button working on a phone before the visitor chooses`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(180_000);
      const { baseUrl } = localE2eEnvironment();
      const messages = path.startsWith("/de/") ? germanMessages : englishMessages;

      for (const colorScheme of SCHEMES) {
        for (const viewport of PHONES) {
          const label = `${colorScheme}-${viewport.width}x${viewport.height}`;
          const context = await browser.newContext({
            baseURL: baseUrl,
            colorScheme,
            reducedMotion: "reduce",
            viewport,
          });
          const page = await context.newPage();
          const errors = collectPageErrors(page);

          try {
            await page.goto(
              `${path}?utm_source=google&utm_medium=cpc&gclid=Cj0Phone_${randomUUID().replaceAll("-", "")}`,
            );
            const card = page.getByTestId("ad-attribution-consent-card");
            await expect(card, label).toBeAttached();

            const first = await settledBar(page);
            expect(first.covers, `${label}: first screen`).toEqual([]);
            expect(first.catchesTaps, `${label}: a hidden bar lets taps through`).toBe(false);
            await attach(page, testInfo, `${label}-first-screen`);

            const signup = heroSignup(page);
            await expectHydrated(signup);
            // A long hero can push the button below the first screen; the visitor scrolls to it.
            await signup.evaluate((anchor) => anchor.scrollIntoView({ block: "center" }));
            const atButton = await settledBar(page);
            expect(atButton.covers, `${label}: at the main button`).toEqual([]);
            expect(
              await signup.evaluate((anchor) => {
                const box = anchor.getBoundingClientRect();
                const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
                return Boolean(hit && anchor.contains(hit));
              }),
              `${label}: the main button takes the tap`,
            ).toBe(true);

            // Past the hero the bar shows, so the choice stays available, still without covering it.
            await revealConsentBar(page);
            const scrolled = await settledBar(page);
            expect(scrolled.visible, `${label}: bar shown below the hero`).toBe(true);
            expect(scrolled.covers, `${label}: below the hero`).toEqual([]);
            await expect(
              card.getByRole("heading", { name: messages.AcquisitionConsent.title, exact: true }),
            ).toBeVisible();
            await expect(card.getByTestId("ad-attribution-consent-description")).toContainText(
              messages.AcquisitionConsent.privacyLink,
            );
            await attach(page, testInfo, `${label}-below-hero`);

            if (colorScheme === "light" && viewport.height === 664) {
              await scrollPublicPage(page, "top");
              await clickHydrated(heroSignup(page));
              await expect(page).toHaveURL(/\/auth\/signup\?/);
              await expect(card, `${label}: no choice made yet`).toBeAttached();
              const onSignup = await settledBar(page);
              expect(onSignup.covers, `${label}: sign-up page`).toEqual([]);
              expect(onSignup.catchesTaps, `${label}: sign-up page lets taps through`).toBe(false);
              await attach(page, testInfo, `${label}-signup`);
              await revealConsentBar(page, "end");
              const signupEnd = await settledBar(page);
              expect(signupEnd.visible, `${label}: bar shown at the end of the sign-up page`).toBe(true);
              expect(signupEnd.covers, `${label}: end of the sign-up page`).toEqual([]);
            }

            expect(errors, label).toEqual([]);
          } finally {
            await context.close();
          }
        }
      }
    });
  }

  for (const viewport of COMPUTERS) {
    const size = `${viewport.width}x${viewport.height}`;
    test(`the running ads' landing pages keep the hero clear on a ${size} computer and the main button works before the visitor chooses`, async ({
      browser,
    }, testInfo) => {
      desktopOnly("A phone project would emulate a computer window at three times its resolution");
      test.setTimeout(240_000);
      const context = await openVisitor(browser, viewport);
      try {
        for (const path of [...RUNNING_PAGES, ...NEXT_PAGES]) {
          const page = await context.newPage();
          const errors = collectPageErrors(page);
          await page.goto(`${path}?utm_source=google&utm_medium=cpc&gclid=Cj0Desk_${randomUUID().replaceAll("-", "")}`);
          const card = page.getByTestId("ad-attribution-consent-card");
          await expect(card, path).toBeAttached();

          const first = await settledBar(page);
          expect(first.covers, `${path}: first screen`).toEqual([]);
          expect(first.catchesTaps, `${path}: a hidden bar lets clicks through`).toBe(false);
          await attach(page, testInfo, `${size}-${path.slice(1).replaceAll("/", "-")}`);

          await revealConsentBar(page);
          const scrolled = await settledBar(page);
          expect(scrolled.visible, `${path}: bar shown below the hero`).toBe(true);
          expect(scrolled.covers, `${path}: below the hero`).toEqual([]);
          expect((await card.boundingBox())?.height ?? Infinity, `${path}: a slim bar`).toBeLessThanOrEqual(
            viewport.height * 0.3,
          );
          await attach(page, testInfo, `${size}-${path.slice(1).replaceAll("/", "-")}-below-hero`);

          await scrollPublicPage(page, "top");
          await clickHydrated(heroSignup(page));
          await expect(page).toHaveURL(/\/auth\/signup\?/);
          await expect(card, `${path}: no choice made yet`).toBeAttached();
          const email = page.locator("#email");
          await expectHydrated(email);
          expect((await settledBar(page)).covers, `${path}: sign-up page`).toEqual([]);
          await email.fill("visitor@example.test");
          await expect(page.locator("#confirmEmail")).toBeVisible();
          expect((await settledBar(page)).covers, `${path}: sign-up page with a longer form`).toEqual([]);
          expect(errors, path).toEqual([]);
          await page.close();
        }
      } finally {
        await context.close();
      }
    });
  }

  test("the bar waits below the title and text of the home page on a small phone and on a phone held sideways", async ({
    browser,
  }, testInfo) => {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      const size = `${viewport.width}x${viewport.height}`;
      const context = await openVisitor(browser, viewport);
      const page = await context.newPage();
      const errors = collectPageErrors(page);
      try {
        await page.goto(`/pl?utm_source=google&utm_medium=cpc&gclid=Cj0Home_${randomUUID().replaceAll("-", "")}`);
        await expect(page.getByTestId("ad-attribution-consent-card"), size).toBeAttached();
        const first = await settledBar(page);
        expect(first.visible, `${size}: first screen`).toBe(false);
        expect(first.catchesTaps, `${size}: a hidden bar lets taps through`).toBe(false);
        await attach(page, testInfo, `home-${size}`);

        await revealConsentBar(page);
        const scrolled = await settledBar(page);
        expect(scrolled.visible, `${size}: bar shown below the hero`).toBe(true);
        expect(scrolled.covers, `${size}: below the hero`).toEqual([]);

        await page.emulateMedia({ media: "print" });
        await expect(page.getByTestId("ad-attribution-consent-card"), `${size}: on paper`).toHaveCSS("display", "none");
        expect(errors, size).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });

  test("a click on the main button that is under way when the bar opens still reaches the sign-up", async ({
    browser,
  }) => {
    desktopOnly("The screen makes no difference here, and a phone project would emulate a computer window");
    const context = await openVisitor(browser, COMPUTERS[0]);
    const page = await context.newPage();
    const errors = collectPageErrors(page);
    const storedChoice = Promise.withResolvers<void>();
    const signupPage = Promise.withResolvers<void>();
    const opensSignup = (request: Request) =>
      request.url().includes("/en/auth/signup?") &&
      request.headers()["rsc"] !== undefined &&
      request.headers()["next-router-prefetch"] === undefined;
    try {
      await page.route("**/en/features/claude-crm?**", async (route) => {
        if (route.request().headers()["next-action"]) await storedChoice.promise;
        await route.fallback();
      });
      await page.route("**/en/auth/signup?**", async (route) => {
        if (opensSignup(route.request())) await signupPage.promise;
        await route.fallback();
      });
      await page.goto(
        `/en/features/claude-crm?utm_source=google&utm_medium=cpc&gclid=Cj0UnderWay_${randomUUID().replaceAll("-", "")}`,
      );
      await expectHydrated(heroSignup(page));
      await Promise.all([page.waitForRequest(opensSignup, { timeout: 15_000 }), clickHydrated(heroSignup(page))]);
      storedChoice.resolve();
      await expect(page.getByTestId("ad-attribution-consent-card")).toBeAttached();
      await expect(page).toHaveURL(/\/en\/features\/claude-crm\?.*cm_ads_pending=\d+/u);
      signupPage.resolve();
      await expect(page).toHaveURL(/\/en\/auth\/signup\?/u);
      expect(errors).toEqual([]);
    } finally {
      storedChoice.resolve();
      signupPage.resolve();
      await context.close();
    }
  });

  test("the bar shows its whole notice or that there is more of it at every width", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    for (const width of [390, 640, 768, 1024, 1366]) {
      const context = await openVisitor(browser, { width, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`/de/lp/statt-excel?gclid=Cj0Width_${randomUUID().replaceAll("-", "")}`);
        await revealConsentBar(page, "end");
        const notice = await page.getByTestId("ad-attribution-consent-description").evaluate((element) => ({
          hidden: element.scrollHeight - element.clientHeight,
          linesShown: element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight),
        }));
        const partOfLine = notice.linesShown % 1;
        expect(
          notice.hidden <= 1 || (partOfLine > 0.2 && partOfLine < 0.9),
          `${width}: ${notice.linesShown.toFixed(2)} lines shown, ${notice.hidden}px hidden`,
        ).toBe(true);
        await attach(page, testInfo, `width-${width}`);
      } finally {
        await context.close();
      }
    }
  });

  for (const { name, path, button } of BUTTONS_FURTHER_DOWN)
    for (const viewport of [PHONES[0], COMPUTERS[1]]) {
      const size = `${viewport.width}x${viewport.height}`;
      test(`${name} works where the bar would lie on a ${size} screen`, async ({ browser }, testInfo) => {
        const context = await openVisitor(browser, viewport);
        const page = await context.newPage();
        const errors = collectPageErrors(page);
        try {
          await page.goto(`${path}?utm_source=google&utm_medium=cpc&gclid=Cj0Down_${randomUUID().replaceAll("-", "")}`);
          await revealConsentBar(page, "end");
          const signup = page.locator(button);
          await expectHydrated(signup);
          await signup.evaluate((anchor) => anchor.scrollIntoView({ block: "end" }));
          const atButton = await settledBar(page);
          expect(atButton.visible, "the bar makes way for the button").toBe(false);
          expect(atButton.catchesTaps, "a hidden bar lets clicks through").toBe(false);
          await attach(page, testInfo, `${size}-${path.slice(1).replaceAll("/", "-")}`);
          await clickHydrated(signup);
          await expect(page).toHaveURL(/\/auth\/signup\?/);
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }

  // A phone visitor of a running ad sees the main button and the price under it on the first screen, without scrolling.
  test("the running ads' landing pages show the main button and its price on the first phone screen", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { baseUrl } = localE2eEnvironment();
    for (const viewport of [...PHONES, { width: 360, height: 640 }]) {
      const context = await browser.newContext({ baseURL: baseUrl, reducedMotion: "reduce", viewport });
      try {
        for (const path of RUNNING_PAGES) {
          const page = await context.newPage();
          const errors = collectPageErrors(page);
          await page.goto(`${path}?utm_source=google&utm_medium=cpc&gclid=Cj0Fold_${randomUUID().replaceAll("-", "")}`);
          await expectHydrated(heroSignup(page));
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const fold = await page.evaluate(() => {
            const hero = document.querySelector("[data-consent-keep-clear]");
            const bottom = (selector: string) => hero?.querySelector(selector)?.getBoundingClientRect().bottom ?? null;
            return {
              button: bottom('a[href*="/auth/signup"]'),
              price: bottom("[data-hero-price-note], [data-ad-landing-price]"),
              height: window.innerHeight,
            };
          });
          const label = `${viewport.width}x${viewport.height} ${path}`;
          expect(fold.button, `${label}: main button`).not.toBeNull();
          expect(fold.price, `${label}: price`).not.toBeNull();
          expect(fold.button ?? Infinity, `${label}: main button above the fold`).toBeLessThanOrEqual(fold.height);
          expect(fold.price ?? Infinity, `${label}: price above the fold`).toBeLessThanOrEqual(fold.height);
          expect(errors, label).toEqual([]);
          await page.close();
        }
      } finally {
        await context.close();
      }
    }
  });

  test("the phone bar shows the whole notice unchanged and the choice still works", async ({ browser }) => {
    const { baseUrl } = localE2eEnvironment();
    const context = await browser.newContext({ baseURL: baseUrl, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await page.goto(`/de/lp/statt-excel?gclid=Cj0Phone_${randomUUID().replaceAll("-", "")}`);
      await revealConsentBar(page, "end");
      const card = page.getByTestId("ad-attribution-consent-card");
      const description = card.getByTestId("ad-attribution-consent-description");
      const expected = germanMessages.AcquisitionConsent.description
        .replaceAll("{provider}", "Google")
        .replace("{days}", "89");
      expect((await description.textContent())?.replace(/\s+/gu, " ").trim()).toBe(
        `${expected} ${germanMessages.AcquisitionConsent.privacyLink}`,
      );
      expect((await card.boundingBox())?.height ?? 0).toBeLessThanOrEqual(844 * 0.3);
      await clickHydrated(
        card.getByRole("button", { name: germanMessages.AcquisitionConsent.necessaryOnly, exact: true }),
      );
      await expect(card).not.toBeAttached();
      expect(new URL(page.url()).searchParams.get("gclid")).toBeNull();
    } finally {
      await context.close();
    }
  });
});
