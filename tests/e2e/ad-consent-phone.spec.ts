import { randomUUID } from "node:crypto";

import type { Page, TestInfo } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import { revealConsentBar, scrollPublicPage } from "./consent-bar";
import { cloudOnly, collectPageErrors, expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { clickHydrated, expectHydrated } from "./workspace-switching";

// Every page a Google Search ad sends visitors to. On a phone the consent card a gclid opens must
// never cover the hero (heading, subline, price, main button), and the main button must work
// before the visitor chooses.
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
      ? [...document.querySelectorAll<HTMLElement>("[data-consent-keep-clear] *")]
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

async function settledBar(page: Page): Promise<BarState> {
  let state: BarState | null = null;
  await expect
    .poll(async () => {
      const previous = state;
      state = await barState(page);
      return previous !== null && JSON.stringify(previous) === JSON.stringify(state);
    })
    .toBe(true);
  return state as unknown as BarState;
}

function heroSignup(page: Page) {
  return page.locator('[data-consent-keep-clear] a[href*="/auth/signup"]').first();
}

async function attach(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test.describe("ad consent bar on a phone", () => {
  cloudOnly("The ad consent card exists in the managed cloud only");

  for (const path of AD_PAGES) {
    test(`${path} keeps the hero clear and the main button working before the visitor chooses`, async ({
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

  // The landing pages of the running Google Search campaigns: a phone visitor sees the main button and the price
  // under it on the first screen, without scrolling.
  test("the running ads' landing pages show the main button and its price on the first phone screen", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { baseUrl } = localE2eEnvironment();
    const running = [
      "/de/features/claude-linkedin",
      "/en/features/claude-linkedin",
      "/de/features/claude-crm",
      "/en/features/claude-crm",
      "/de/lp/statt-excel",
    ];
    for (const viewport of [...PHONES, { width: 360, height: 640 }]) {
      const context = await browser.newContext({ baseURL: baseUrl, reducedMotion: "reduce", viewport });
      try {
        for (const path of running) {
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
