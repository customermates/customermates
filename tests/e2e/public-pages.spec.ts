import type { Locator, Page } from "@playwright/test";

import { SUPPORT_EMAIL } from "@/core/config/brand";
import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";
import { marketingLocalesForPath } from "@/i18n/locale-registry";

import { publicPath, publicUrlPattern } from "./app-paths";
import { expect, test } from "./fixtures";
import { brokenWords, smallTargets, unclearKeyboardMarks } from "./layout-checks";
import { anonymous } from "./view-sharing-helpers";
import { clickHydrated, e2eAppMode, expectHydrated } from "./workspace-switching";

const THEMES = ["light", "dark"] as const;

async function openHomepage(page: Page, theme: (typeof THEMES)[number], reducedMotion: "reduce" | "no-preference") {
  await page.emulateMedia({ colorScheme: theme, reducedMotion });
  await page.addInitScript((value) => {
    try {
      localStorage.setItem("theme", value);
    } catch {
      return;
    }
  }, theme);
  await page.goto(publicPath("/"));
  await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
  const film = page.locator("[data-product-film]");
  await film.scrollIntoViewIfNeeded();
  return {
    film,
    video: film.locator("video"),
    play: film.locator("[data-film-play]"),
    poster: (name: (typeof THEMES)[number]) => film.locator(`[data-product-film-poster="${name}"]`),
  };
}

async function expectPosterOnly(film: Awaited<ReturnType<typeof openHomepage>>, theme: (typeof THEMES)[number]) {
  const other = theme === "dark" ? "light" : "dark";
  await expect(film.poster(theme)).toBeVisible();
  await expect(film.poster(other)).toBeHidden();
  await expect
    .poll(() => film.poster(theme).evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
    .toBe(true);
}

test.describe("homepage film", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  for (const theme of THEMES) {
    test(`shows the ${theme} poster with a play button until playback starts, then the film with native controls`, async ({
      browser,
    }, testInfo) => {
      const visitor = await anonymous(browser, testInfo);
      try {
        const { page } = visitor;
        const film = await openHomepage(page, theme, "reduce");

        await expect(film.play).toBeVisible();
        await expect(film.play).toHaveAttribute("aria-label", "Play the film");
        await expect(film.video).not.toHaveAttribute("data-film-ready", "");
        await expect(film.video).toHaveCSS("opacity", "0");
        await expect(film.video).toHaveAttribute("aria-hidden", "true");
        await expect(film.video).toHaveJSProperty("controls", false);
        await expectPosterOnly(film, theme);
        await page.waitForTimeout(1500);
        expect(await film.video.evaluate((video: HTMLVideoElement) => [video.paused, video.currentTime])).toEqual([
          true,
          0,
        ]);
        await expect(film.play).toBeVisible();

        await film.play.click();

        await expect(film.video).toHaveAttribute("data-film-ready", "");
        await expect(film.video).toHaveCSS("opacity", "1");
        await expect(film.video).toHaveAttribute("aria-hidden", "false");
        await expect(film.video).toHaveJSProperty("controls", true);
        await expect(film.play).toHaveCount(0);
        await expect.poll(() => film.video.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0);
        expect(await film.video.evaluate((video: HTMLVideoElement) => [video.paused, video.muted])).toEqual([
          false,
          false,
        ]);
        await page.screenshot({ path: testInfo.outputPath(`film-${theme}-playing.png`), animations: "disabled" });
        expect(visitor.errors).toEqual([]);
      } finally {
        await visitor.close();
      }
    });
  }

  test("starts muted by itself once the film is mostly in view when the visitor accepts motion", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const film = await openHomepage(page, "light", "no-preference");

      await expect(film.video).toHaveAttribute("data-film-ready", "", { timeout: 30_000 });
      await expect(film.play).toHaveCount(0);
      await expect(film.video).toHaveCSS("opacity", "1");
      await expect(film.video).toHaveJSProperty("controls", true);
      await expect.poll(() => film.video.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0);
      expect(await film.video.evaluate((video: HTMLVideoElement) => [video.paused, video.muted])).toEqual([
        false,
        true,
      ]);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("does not start before the film is in view, and the poster and play button wait for it", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
      await page.goto(publicPath("/"));
      const video = page.locator("[data-product-film] video");
      await page.waitForLoadState("load");
      expect(
        await video.evaluate((element: HTMLVideoElement) => {
          const box = element.getBoundingClientRect();
          return Math.max(0, Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0)) / box.height;
        }),
      ).toBeLessThan(0.35);
      await page.waitForTimeout(2500);
      expect(await video.evaluate((element: HTMLVideoElement) => [element.paused, element.currentTime])).toEqual([
        true,
        0,
      ]);
      await expect(video).not.toHaveAttribute("data-film-ready", "");
      await expect(page.locator("[data-product-film] [data-film-play]")).toHaveCount(1);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("public navbar", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  test("shows its desktop actions only on pages that offer them", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 1440, height: 900 });
      const header = page.locator("[data-public-scrollport] > header");
      const actions = header.locator("[data-public-nav-actions]");
      const login = actions.getByRole("link", { name: "Sign in", exact: true });
      const trial = header.locator("[data-public-nav-trial]");

      await page.goto(publicPath("/auth/signin"));
      await expect(header.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
      await expect(actions).toHaveCount(0);
      await expect(header.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
      await expect(trial).toHaveCount(0);

      await page.goto(publicPath("/"));
      await expect(actions).toBeVisible();
      await expect(login).toBeVisible();
      await expect(trial).toBeVisible();
      await expect(trial).toHaveText("Start free trial");

      await page.goto(publicPath("/auth/signup"));
      await expect(actions).toBeVisible();
      await expect(login).toBeVisible();
      await expect(trial).toHaveCount(0);

      await page.goto(publicPath("/auth/signin"));
      await expect(actions).toHaveCount(0);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("keeps the trial one tap away on a phone and above the docs", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const trial = page.locator("[data-header-trial]");
      const label = trial.locator("span").filter({ visible: true });

      for (const width of [360, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(publicPath("/pricing"));
        await expect(trial).toBeVisible();
        await expect(label).toHaveText("Try free");
        expect(
          await page
            .locator("[data-public-scrollport] > header")
            .evaluate((header) => header.scrollWidth - header.clientWidth),
        ).toBe(0);

        await page.goto(publicPath("/docs/quickstart"));
        await expect(label).toHaveText("Try free");
        const title = page.locator('[data-slot="breadcrumb-page"]');
        await expect(title).toBeVisible();
        expect(await title.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(publicPath("/docs/quickstart"));
      await expect(label).toHaveText("Start free trial");
      await clickHydrated(trial);
      await expect(page).toHaveURL(publicUrlPattern("/auth/signup"));
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("leaves room between the logo and the trial on the smallest phone", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const header = page.locator("[data-public-scrollport] > header");
      const logo = header.locator('img[src*="customermates.svg"]').filter({ visible: true });
      const trial = header.locator("[data-header-trial]");
      await page.setViewportSize({ width: 320, height: 568 });
      for (const address of [publicPath("/pricing"), publicPath("/pricing", "pl")]) {
        await page.goto(address);
        await expect(trial).toBeVisible();
        const [left, right] = [(await logo.boundingBox())!, (await trial.boundingBox())!];
        expect(right.x - left.x - left.width, address).toBeGreaterThanOrEqual(8);
        await expect(logo).toHaveCSS("object-fit", "contain");
        expect(await header.evaluate((element) => element.scrollWidth - element.clientWidth), address).toBe(0);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("keeps the title of an opened menu group in view on a small phone", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const menu = page.locator("[data-public-nav-mobile]");
      const titles = menu.locator("summary");
      for (const [width, height] of [
        [320, 568],
        [740, 360],
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto(publicPath("/pricing"));
        await clickHydrated(page.getByRole("button", { name: "Menu", exact: true }));
        await titles.nth(0).click();
        await titles.nth(1).click();
        await expect(menu.locator("details[open]")).toHaveCount(1);
        await expect(titles.nth(1), `${width} x ${height}`).toBeInViewport({ ratio: 1 });
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("stays solid so cards scrolled under it do not show through", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/pricing"));
      const header = page.locator("[data-public-scrollport] > header");
      await expect(page.locator('[data-pricing-featured="true"]')).toBeVisible();
      await page.locator("[data-public-scrollport]").evaluate((scrollport) => {
        scrollport.scrollTop = 400;
      });

      const surface = await header.evaluate((element) => {
        const style = getComputedStyle(element);
        const probe = document.createElement("canvas").getContext("2d")!;
        probe.fillStyle = style.backgroundColor;
        probe.fillRect(0, 0, 1, 1);
        return { alpha: probe.getImageData(0, 0, 1, 1).data[3], backdrop: style.backdropFilter };
      });
      expect(surface).toEqual({ alpha: 255, backdrop: "none" });
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

const FORMER_THIRD_PARTY_HOSTS = [
  "lmsqueezy.com",
  "flagcdn.com",
  "uneed.best",
  "sf-syn.com",
  "twelve.tools",
  "wired.business",
  "open-launch.com",
];

function isFormerThirdPartyHost(url: string) {
  const { hostname } = new URL(url);
  return FORMER_THIRD_PARTY_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

const KEYBOARD_PAGES = ["/", "/compare/attio-alternative", "/templates", "/docs/mcp", "/docs/openapi/getUserProfile"];

test.describe("short facts under the buttons of a page", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  test("start no line with a separator on a phone", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      for (const path of ["/", "/pricing"]) {
        await page.goto(publicPath(path));
        const facts = page.locator(".homepage-hero-assurances > li");
        await expect(facts).toHaveCount(3);
        const dotted = await facts.evaluateAll((items) =>
          items
            .filter((item, index) => {
              const previous = items[index - 1]?.getBoundingClientRect();
              const startsLine = item.getBoundingClientRect().top !== previous?.top;
              return startsLine && getComputedStyle(item, "::before").content !== "none";
            })
            .map((item) => item.textContent),
        );
        expect(dotted, path).toEqual([]);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

function mainButtons(page: Page) {
  return page.locator("main .mk-button").filter({ visible: true });
}

/** Main buttons whose text leaves them at the side or whose arrow has lost its size. */
function cutButtons(page: Page) {
  return mainButtons(page).evaluateAll((buttons) =>
    buttons
      .filter((button) => {
        const { left, right } = button.getBoundingClientRect();
        const content = document.createRange();
        content.selectNodeContents(button);
        const { left: start, right: end } = content.getBoundingClientRect();
        const arrow = button.querySelector("svg[data-mk-arrow]")?.getBoundingClientRect().width ?? 16;
        return start < left + 1 || end > right - 1 || arrow < 16;
      })
      .map((button) => button.textContent),
  );
}

test.describe("public pages on a narrow phone", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  test("show the whole text of every main button and an arrow of full size, in long languages too", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 320, height: 568 });
      for (const path of ["/", "/pricing", "/blog/outlook-crm-integration"]) {
        for (const address of [
          publicPath(path, "de"),
          publicPath(path, "es"),
          publicPath(path, "nl"),
          publicPath(path, "pl"),
        ]) {
          await page.goto(address);
          expect(await mainButtons(page).count(), address).toBeGreaterThan(1);
          expect(await cutButtons(page), address).toEqual([]);
        }
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(publicPath("/pricing", "pl"));
      const heights = await mainButtons(page).evaluateAll((buttons) =>
        buttons.map((button) => (button as HTMLElement).offsetHeight),
      );
      expect([...new Set(heights)].sort(), "one line each on a wide screen").toEqual([40, 46]);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("open a mail with a tap on the support address, which breaks nowhere but after its @ sign, on a tablet too", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const { path, reach, size } of [
        { path: "/contact", reach: 21, size: { width: 320, height: 568 } },
        { path: "/affiliate", reach: 21, size: { width: 320, height: 568 } },
        { path: "/contact", reach: 11, size: { width: 768, height: 1024 } },
      ]) {
        await page.setViewportSize(size);
        await page.goto(publicPath(path));
        const address = page
          .locator(`main a[href="mailto:${SUPPORT_EMAIL}"]`, { hasText: SUPPORT_EMAIL })
          .filter({ visible: true })
          .first();
        await address.scrollIntoViewIfNeeded();
        const shown = await address.evaluate((link, reach) => {
          const { left, right, top, width, height } = link.getBoundingClientRect();
          const [x, y] = [left + width / 2, top + height / 2];
          const linesOf = (part: ChildNode) => {
            const text = document.createRange();
            text.selectNodeContents(part);
            return text.getClientRects().length;
          };
          return {
            fits: right <= link.parentElement!.getBoundingClientRect().right + 1,
            lines: [...link.childNodes].filter((part) => part.nodeType === Node.TEXT_NODE).map(linesOf),
            takesTap: [-reach, 0, reach].every((offset) => link.contains(document.elementFromPoint(x, y + offset))),
          };
        }, reach);
        expect(shown, `${path} at ${size.width} px`).toEqual({ fits: true, lines: [1, 1], takesTap: true });
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("split only long words at the end of a line and cut none", async ({ browser, browserName }, testInfo) => {
    test.skip(browserName === "webkit", "Safari has no limit for the length of a word that it splits");
    const visitor = await anonymous(browser, testInfo);
    const shortWords = async (parts: Locator) => (await brokenWords(parts)).filter((word) => word.length < 14);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 320, height: 568 });
      for (const [path, locale] of [
        ["/blog", "de"],
        ["/compare/attio-alternative", "de"],
        ["/compare/attio-alternative", "nl"],
      ]) {
        await page.goto(publicPath(path, locale));
        const heading = page.locator("[data-cta-section] h2");
        await expect(heading, `${locale} ${path}`).toHaveCount(1);
        expect(await brokenWords(heading), `${locale} ${path}, closing card`).toEqual([]);
        const cut = await page
          .locator("footer li")
          .evaluateAll((items) =>
            items.filter((item) => item.scrollWidth > item.clientWidth).map((item) => item.textContent),
          );
        expect(cut, `${locale} ${path}, footer`).toEqual([]);
      }

      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(publicPath("/compare/hubspot-vs-salesforce"));
        expect(await shortWords(page.locator("[data-comparison-mobile]")), `comparison at ${width} px`).toEqual([]);
      }

      await page.setViewportSize({ width: 844, height: 390 });
      await page.goto(publicPath("/pricing"));
      expect(await shortWords(page.locator("main table")), "pricing on a phone held sideways").toEqual([]);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("keep the largest title inside the margins and smaller on a phone held sideways", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const title = page.locator("h1.mk-hero");
      await page.setViewportSize({ width: 320, height: 568 });
      for (const address of [publicPath("/", "de"), publicPath("/", "it")]) {
        await page.goto(address);
        const { x, width } = (await title.boundingBox())!;
        expect(x, address).toBeGreaterThanOrEqual(20);
        expect(x + width, address).toBeLessThanOrEqual(300);
      }

      for (const path of ["/", "/pricing", "/compare/hubspot-alternative"]) {
        await page.setViewportSize({ width: 844, height: 390 });
        await page.goto(publicPath(path));
        await expect(title, `${path} on a phone held sideways`).toHaveCSS("font-size", "32px");
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(title, `${path} on a wide screen`).toHaveCSS("font-size", "72px");
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("make a card of the blog as high as its text, and equally high only beside each other", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    const heights = async () => {
      const cards = visitor.page.locator('[data-hub-results] [data-slot="link-card"]');
      const all = await cards.evaluateAll((elements) => elements.map((card) => card.getBoundingClientRect().height));
      return new Set(all.map(Math.round));
    };
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/blog"));
      expect((await heights()).size).toBeGreaterThan(1);

      await page.setViewportSize({ width: 1440, height: 900 });
      expect((await heights()).size).toBe(1);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("find a template without zooming in, and keep the choice on the way back", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const field = page.locator('[data-template-gallery] input[type="search"]');
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const address of [
        publicPath("/templates"),
        publicPath("/templates", "nl"),
        publicPath("/templates", "pl"),
      ]) {
        await page.goto(address);
        const foot = page.locator("[data-template-card] .mk-caption").last();
        expect((await foot.boundingBox())!.height, `${address}: one line on a wide screen`).toBeLessThan(40);
      }

      await page.setViewportSize({ width: 320, height: 568 });
      for (const locale of marketingLocalesForPath("/templates")) {
        await page.goto(publicPath("/templates", locale));
        const { room, size } = await field.evaluate((input: HTMLInputElement) => {
          const { font, fontSize } = getComputedStyle(input);
          const context = document.createElement("canvas").getContext("2d")!;
          context.font = font;
          return { room: input.clientWidth - context.measureText(input.placeholder).width, size: fontSize };
        });
        expect(size, locale).toBe("16px");
        expect(room, `${locale}: room for the placeholder and the mark that clears the field`).toBeGreaterThan(14);
      }

      await page.goto(publicPath("/templates"));
      const area = page.locator("[data-template-gallery] button").nth(1);
      await clickHydrated(area);
      await field.fill("a");
      const shown = await page.locator("[data-template-card]").count();
      await page.locator("[data-template-card] a").first().click();
      await expect(page).toHaveURL(publicUrlPattern("/templates/[a-z0-9-]+$"));
      await page.goBack();
      await expect(area).toHaveAttribute("aria-pressed", "true");
      await expect(field).toHaveValue("a");
      await expect(page.locator("[data-template-card]")).toHaveCount(shown);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("show the whole line above the title of the home page in every language", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const line = page.locator("[data-homepage-hero] .homepage-hero-badge");
      await page.setViewportSize({ width: 320, height: 568 });
      for (const locale of marketingLocalesForPath("/")) {
        await page.goto(publicPath("/", locale));
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await expect(line).toBeVisible();
        expect(await line.evaluate((element) => element.scrollWidth - element.clientWidth), locale).toBe(0);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("let a finger hit every link of the footer in an area of 24 px", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      for (const address of [publicPath("/"), publicPath("/", "de")]) {
        await page.goto(address);
        const parts = page.locator("footer div:has(> div > a[aria-label]), footer ul, footer p:has(a)");
        for (const part of await parts.all()) {
          await part.evaluate((element) => element.scrollIntoView({ block: "center" }));
          const { measured, small } = await smallTargets(part);
          expect(measured, address).toBeGreaterThan(0);
          expect(small, address).toEqual([]);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("show every channel, agent and footer badge to people who switched motion off", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(publicPath("/"));
        for (const [items, count] of [
          [page.locator('[data-homepage-section="integrations"] li'), 11],
          [page.locator(".footer-badges-track > *"), 7],
        ] as const) {
          const boxes = await items
            .filter({ visible: true })
            .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
          expect(boxes).toHaveLength(count);
          expect(boxes.filter(({ left, right }) => left < 19 || right > width - 19)).toEqual([]);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("public pages with the keyboard", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  test("every control shows one whole mark, below the header and inside the window, down the page and back up", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(300_000);
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const width of testInfo.project.use.isMobile ? [390] : [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const path of KEYBOARD_PAGES) {
          await page.goto(publicPath(path));
          await expectHydrated(page.getByRole("button").first());
          const { reached, unclear } = await unclearKeyboardMarks(page.locator("body"));
          expect.soft(reached, `${path} at ${width}`).toBeGreaterThan(10);
          expect.soft(unclear, `${path} at ${width}`).toEqual([]);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("a wide table scrolls sideways until the link the keyboard reaches is whole and clear of the fade", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/blog/customer-acquisition"));
      const table = page.locator("main table").filter({ hasText: "Cold calling" }).first();
      const link = table.getByRole("link", { name: "cold calling guide" });
      await expect(table.locator("xpath=../following-sibling::*[@data-table-scroll-hint]")).toBeAttached();
      const hidden = () =>
        link.evaluate((element) => {
          const { left, right } = element.getBoundingClientRect();
          const frame = element.closest("table")!.parentElement!;
          const fade = frame.nextElementSibling?.getBoundingClientRect().left ?? frame.getBoundingClientRect().right;
          return Math.max(0, frame.getBoundingClientRect().left - left, right - fade);
        });
      expect(await hidden()).toBeGreaterThan(0);

      await link.focus();
      await expect.poll(hidden).toBe(0);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("the cards of the home page that lie on top of each other", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted root opens the sign-in page instead of the home page");

  const LOWEST_WINDOW = 640;

  const cards = (page: Page) => page.locator("#pillars li[data-pillar]");

  const positions = (page: Page) =>
    cards(page).evaluateAll((elements) => elements.map((element) => getComputedStyle(element).position));

  const widthsAtTheEnd = (page: Page) =>
    cards(page).evaluateAll(async (elements) => {
      const { height, top } = elements[0].parentElement!.getBoundingClientRect();
      const column = elements[0].closest("[data-public-scrollport]")!;
      for (const scrolls of [column, document.documentElement])
        scrolls.scrollBy({ behavior: "instant", top: top + 0.8 * height });
      // An animation that follows the scroll takes its new place with the next frame.
      for (let frame = 0; frame < 2; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      const widths = elements.map((element) => element.getBoundingClientRect().width);
      return widths.map((width) => Number((width / widths.at(-1)!).toFixed(2)));
    });

  test("narrow step by step behind the front card while the page scrolls, for whoever wants motion", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const [width, height] of [
        [1440, 900],
        [1280, 720],
      ]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.goto(publicPath("/"));
        const narrows = await page.evaluate(() => CSS.supports("animation-timeline: view()"));

        await expect.poll(() => widthsAtTheEnd(page)).toEqual(narrows ? [0.88, 0.92, 0.96, 1] : [1, 1, 1, 1]);
        expect(await positions(page)).toEqual(["sticky", "sticky", "sticky", "sticky"]);

        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect.poll(() => widthsAtTheEnd(page)).toEqual([1, 1, 1, 1]);
        expect(await positions(page)).toEqual(["sticky", "sticky", "sticky", "sticky"]);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("can each be read to the end before the next one covers it whole, in every language", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(300_000);
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const overhangs = () =>
        cards(page).evaluateAll((elements) => {
          const ends = elements.map(
            (element) => Number.parseFloat(getComputedStyle(element).top) + element.clientHeight,
          );
          const over = (end: number, limit: number) => Math.max(0, Math.round(end - limit));
          const covered = ends.slice(0, -1);
          return {
            belowTheNextCard: covered.map((end, index) => over(end, ends[index + 1])),
            belowTheWindow: covered.map((end) => over(end, window.innerHeight)),
          };
        });
      for (const width of [1024, 1280]) {
        await page.setViewportSize({ width, height: LOWEST_WINDOW });
        for (const locale of marketingLocalesForPath("/")) {
          await page.goto(publicPath("/", locale));
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          expect(await positions(page), `${locale} at ${width}`).toEqual(["sticky", "sticky", "sticky", "sticky"]);
          expect(await overhangs(), `${locale} at ${width}`).toEqual({
            belowTheNextCard: [0, 0, 0],
            belowTheWindow: [0, 0, 0],
          });
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("lie one below the other in a low window, on a phone and on paper", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const [width, height, media] of [
        [1280, LOWEST_WINDOW - 1, "screen"],
        [390, 844, "screen"],
        [1440, 900, "print"],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ media });
        await page.goto(publicPath("/"));

        const where = `${width} × ${height}, ${media}`;
        await expect.poll(() => widthsAtTheEnd(page), where).toEqual([1, 1, 1, 1]);
        expect(await positions(page), where).toEqual(["static", "static", "static", "static"]);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("bring a covered card forward once the keyboard reaches something in it", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(publicPath("/"));
      const covered = cards(page).first().getByRole("heading");
      await expectHydrated(covered);
      await covered.evaluate((heading) => {
        heading.tabIndex = 0;
      });
      const inFront = () =>
        covered.evaluate((heading) => {
          const { height, left, top, width } = heading.getBoundingClientRect();
          return document.elementFromPoint(left + width / 2, top + height / 2) === heading;
        });
      await cards(page)
        .last()
        .evaluate((card) => card.scrollIntoView({ behavior: "instant", block: "center" }));
      await expect.poll(inFront).toBe(false);

      await page.keyboard.press("Shift");
      await covered.focus();
      await expect.poll(inFront).toBe(true);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("a printed page", () => {
  test("holds the whole text, and nothing lies over it", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const upright = { width: 718, height: 1047 };
      const lengthwise = { width: 1047, height: 718 };
      // A self-hosted root opens the sign-in page instead of the home page.
      const home = e2eAppMode() === "self-hosted" ? [] : ["/"];
      await page.emulateMedia({ media: "print", reducedMotion: "no-preference" });
      for (const { path, sheet } of [
        ...[
          ...home,
          "/privacy",
          "/subprocessors",
          "/features",
          "/for/consultants",
          "/templates/client-tracker",
          "/blog/ai-crm",
          "/docs/app-company",
          "/docs/app-records",
          "/docs/mcp",
          "/docs/openapi/queryRecords",
        ].map((path) => ({ path: publicPath(path), sheet: upright })),
        { path: publicPath("/blog/crm-comparison", "pl"), sheet: upright },
        ...[...home, "/docs/mcp", "/docs/openapi/queryRecords"].map((path) => ({
          path: publicPath(path),
          sheet: lengthwise,
        })),
      ]) {
        const where = `${path} at ${sheet.width}`;
        await page.setViewportSize(sheet);
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const paper = await page.evaluate(() => {
          const named = (element: Element) =>
            `${element.localName} ${element.getAttribute("data-slot") ?? element.id}: ${element.textContent!.trim().slice(0, 40)}`;
          const inked = (element: Element) =>
            element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
          const shown = [...document.body.querySelectorAll<HTMLElement>(":not(svg, svg *)")].filter(
            (element) => element.checkVisibility() && element.clientHeight > 1,
          );
          const blocks = shown
            .filter(
              (element) =>
                inked(element) && !getComputedStyle(element).display.startsWith("inline") && element.innerText.trim(),
            )
            .map((element) => ({ element, box: element.getBoundingClientRect() }));
          const besideEachOther = Map.groupBy(blocks, ({ element }) => element.parentElement);
          const overlaps = (one: DOMRect, other: DOMRect) =>
            Math.min(one.right, other.right) - Math.max(one.left, other.left) > 2 &&
            Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 2;
          const cuts = (box: Element) => {
            const { overflow } = getComputedStyle(box);
            return (
              /auto|scroll/.test(overflow) ||
              (overflow !== "visible" && box.matches(".homepage-marquee, .footer-badges-mask, :has(table, pre)"))
            );
          };
          const holdsMore = (box: Element) =>
            box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1;
          const waiting = [
            ...document.querySelectorAll(
              "main :is([data-reveal], .desk-reveal, .desk-intent-done, [data-composer-state] > :first-child, details > :not(summary, nav))",
            ),
          ];
          const text = document.querySelector("main")!.innerText;
          const fields = [...document.querySelectorAll("textarea")];
          return {
            cut: shown.filter((box) => cuts(box) && holdsMore(box)).map(named),
            missing: [
              ...waiting.filter((block) => !inked(block)),
              ...fields.filter((field) => !text.includes(field.value.trim().split("\n").at(-1)!)),
            ].map(named),
            over: [
              ...shown.filter((element) => getComputedStyle(element).position === "fixed"),
              ...[...besideEachOther.values()].flatMap((siblings) =>
                siblings
                  .filter(({ box }, index) => siblings.slice(0, index).some((other) => overlaps(box, other.box)))
                  .map(({ element }) => element),
              ),
            ].map(named),
            height: document.documentElement.scrollHeight,
          };
        });
        expect.soft(paper.cut, where).toEqual([]);
        expect.soft(paper.missing, where).toEqual([]);
        expect.soft(paper.over, where).toEqual([]);
        expect.soft(paper.height, where).toBeGreaterThan(2 * sheet.height);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("public page third parties", () => {
  test("a plain homepage visit requests no affiliate script and no outside badge or flag image", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 1440, height: 900 });
      const requested: string[] = [];
      page.on("request", (request) => requested.push(request.url()));

      await page.goto("/en", { waitUntil: "load" });
      await page.mouse.move(200, 200);
      await page.evaluate(() => document.dispatchEvent(new WheelEvent("wheel", { deltaY: 600, bubbles: true })));
      await page.keyboard.press("Shift");
      await page.locator("[data-public-scrollport]").evaluate((scrollport) => {
        scrollport.scrollTop = scrollport.scrollHeight;
      });
      await page.locator('summary[aria-label^="Language:"]').filter({ visible: true }).first().click();
      if (process.env.APP_MODE !== "self-hosted") {
        await expect
          .poll(() => requested.some((url) => new URL(url).pathname === "/images/flags/de.svg"))
          .toBe(true);
      }
      // The affiliate script used to load on the first interaction or once the page was idle, within four seconds.
      await page.waitForTimeout(5000);

      expect(requested.filter(isFormerThirdPartyHost)).toEqual([]);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("a visit through an affiliate link requests the affiliate script at once", async ({ browser }, testInfo) => {
    test.skip(process.env.APP_MODE === "self-hosted", "The affiliate program is part of the cloud service only");
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const requested: string[] = [];
      page.on("request", (request) => requested.push(request.url()));

      await page.goto("/en?aff=e2e-referral");

      await expect.poll(() => requested.includes("https://lmsqueezy.com/affiliate.js")).toBe(true);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("page changes on the public site", () => {
  test("open a linked section on a full load and from the menu, and every other page at its top", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const scrollport = page.locator("[data-public-scrollport]");
      const header = scrollport.locator("> header");
      const productMenu = header.locator('[data-public-nav-trigger="product"]');
      const allFeatures = page.locator("#all-features h2");

      const expectOpenAtAllFeatures = async () => {
        await expect(page).toHaveURL(/\/en\/features#all-features$/);
        await expect(allFeatures).toBeInViewport({ ratio: 1 });
        const headerBottom = await header.evaluate((element) => element.getBoundingClientRect().bottom);
        await expect
          .poll(() => allFeatures.evaluate((element) => element.getBoundingClientRect().top))
          .toBeGreaterThanOrEqual(headerBottom);
      };
      const position = () => scrollport.evaluate((element) => element.scrollTop);
      const expectOpenAtItsTop = async () => {
        await expect.poll(position).toBe(0);
        // A glide still under way moves the page again after the reset, so look a second time.
        const settledPosition = await scrollport.evaluate(
          (element) => new Promise<number>((resolve) => setTimeout(() => resolve(element.scrollTop), 500)),
        );
        expect(settledPosition).toBe(0);
      };

      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(publicPath("/pricing"));
        await page.goto(`${publicPath("/features")}#all-features`);
        await expectHydrated(header.locator("a").first());
        await expectOpenAtAllFeatures();
      }

      await page.goto(publicPath("/pricing"));
      await clickHydrated(productMenu);
      await page.getByRole("link", { name: "All features", exact: true }).click();
      await expectOpenAtAllFeatures();

      await page.locator("#all-features a").first().click();
      await expect(page).toHaveURL(publicUrlPattern("/features/[a-z-]+$"));
      await expectOpenAtItsTop();

      await page.locator(`footer a[href="${publicPath("/pricing")}"]`).click();
      await expect(page).toHaveURL(publicUrlPattern("/pricing$"));
      await expectOpenAtItsTop();

      for (let hurriedVisit = 0; hurriedVisit < 3; hurriedVisit += 1) {
        await clickHydrated(productMenu);
        await page.getByRole("link", { name: "All features", exact: true }).click();
        await page.locator("#all-features a").first().click();
        await expect(page).toHaveURL(publicUrlPattern("/features/[a-z-]+$"));
        await expectOpenAtItsTop();
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("lead back to where the reader left an article, also from the docs and after a link in its contents", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const scrollport = page.locator("[data-public-scrollport]");
      const position = () => scrollport.evaluate((element) => element.scrollTop);
      const followAndComeBack = async (path: string) => {
        const address = page.url();
        const link = scrollport.locator(`footer a[href="${publicPath(path)}"]`);
        await link.scrollIntoViewIfNeeded();
        const leftAt = await position();
        expect(leftAt).toBeGreaterThan(1000);
        await link.click();
        await expect(page).toHaveURL(publicUrlPattern(`${path}$`));
        await page.goBack();
        await expect(page).toHaveURL(address);
        await expect(page.getByRole("heading", { level: 1 })).toContainText("Outlook");
        await expect.poll(position).toBeCloseTo(leftAt, 0);
      };

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(publicPath("/blog/outlook-crm-integration"));
      await expectHydrated(scrollport.locator("> header a").first());
      await followAndComeBack("/pricing");
      await followAndComeBack("/docs");

      await scrollport.locator('aside a[href^="#"]').nth(2).click();
      await expect(page).toHaveURL(publicUrlPattern("/blog/outlook-crm-integration#.+$"));
      await followAndComeBack("/pricing");
      await followAndComeBack("/docs");
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("on a phone the page list of the docs closes on choosing, and back leads to where one was reading", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const column = page.locator("#scroll-container");
      const list = page.locator('[data-mobile="true"]');
      const title = page.getByRole("heading", { level: 1 });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/docs/webhooks"));
      const webhooks = await title.innerText();
      await column.locator("h2").nth(6).scrollIntoViewIfNeeded();
      const leftAt = await column.evaluate((element) => element.scrollTop);
      expect(leftAt).toBeGreaterThan(1000);

      await clickHydrated(page.locator("#sidebar-trigger"));
      await list.locator(`a[href="${publicPath("/docs/mcp")}"]`).click();
      await expect(page).toHaveURL(publicUrlPattern("/docs/mcp$"));
      await expect(list).toHaveCount(0);
      await expect(title).not.toHaveText(webhooks);
      await expect(title).toBeInViewport({ ratio: 1 });

      await page.goBack();
      await expect(title).toHaveText(webhooks);
      await expect.poll(() => column.evaluate((element) => element.scrollTop)).toBeCloseTo(leftAt, 0);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("documentation", () => {
  test("ends with the whole footer of the site", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const footer = page.getByRole("main").locator("footer");
      const imprint = footer.getByRole("link", { name: "Imprint", exact: true });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        for (const path of ["/docs", "/docs/quickstart", "/docs/openapi"]) {
          await page.goto(publicPath(path));
          await imprint.scrollIntoViewIfNeeded();
          await expect(imprint, `${path} at ${width} px`).toBeInViewport({ ratio: 1 });
          const hidden = await footer.evaluate((element) => element.scrollHeight - element.clientHeight);
          expect(hidden, `${path} at ${width} px`).toBeLessThanOrEqual(1);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("live demo in the docs", () => {
  test.skip(e2eAppMode() === "self-hosted", "A self-hosted instance links to the demo and never embeds it");

  test("shows a still picture at once, and loads the demo over it on a wide screen only", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const requested: string[] = [];
      await page.route("https://demo.customermates.com/**", (route) => {
        requested.push(route.request().url());
        return route.fulfill({ body: "<!doctype html><title>Demo</title><main>Demo</main>", contentType: "text/html" });
      });
      const preview = page.locator("[data-live-preview]");
      const picture = preview.locator("img").filter({ visible: true });
      const link = preview.locator("[data-live-demo-link]");
      const frame = preview.locator("iframe");
      const demo = frame.contentFrame().getByRole("main");
      const openDocs = async (width: number) => {
        await page.goto("about:blank");
        await page.setViewportSize({ width, height: 844 });
        await page.goto(publicPath("/docs"));
        await expectHydrated(page.getByRole("main").locator("header a").first());
        await expect(picture).toHaveCount(1);
        await expect(picture).toBeInViewport();
        await expect
          .poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
          .toBe(true);
      };

      await openDocs(390);
      await expect(link.locator("span")).toBeInViewport({ ratio: 1 });
      await expect(link).toHaveAttribute("href", /^https:\/\/demo\.customermates\.com\/en\/w\/[a-z-]+\/dashboard/);
      await expect(frame).toHaveCount(0);
      expect(requested).toEqual([]);

      await openDocs(1440);
      await expect(link).toBeHidden();
      await expect(demo).toHaveText("Demo");
      expect(requested).toHaveLength(1);
      await expect(frame).toHaveCSS("opacity", "0");
      await demo.evaluate((_, message) => window.parent.postMessage(message, "*"), DEMO_READY_MESSAGE);
      await expect(frame).toHaveCSS("opacity", "1");
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("card that leads to another page", () => {
  test("opens it from its text and from its foot, not only from its title", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const [path, cards] of [
        ["/templates", "[data-template-card]"],
        ["/blog", "[data-hub-results] > article"],
      ]) {
        for (const spot of ["text", "foot"]) {
          await page.goto(publicPath(path));
          const card = page.locator(cards).first();
          const target = await card.getByRole("link").getAttribute("href");
          await card.scrollIntoViewIfNeeded();
          const box = (await card.boundingBox())!;
          await card.click({ position: { x: 60, y: spot === "text" ? box.height / 2 : box.height - 32 } });
          await expect(page, `${path}, a click on the ${spot}`).toHaveURL(new RegExp(`${target}$`));
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("blog post", () => {
  test("offers the trial once, right before its first section", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.goto(publicPath("/blog/outlook-crm-integration"));

      const offer = page.locator("[data-article-offer]");
      await expect(offer).toHaveCount(1);
      await expect(offer.getByRole("link").first()).toHaveAttribute("href", publicPath("/auth/signup?job=followup"));
      await expect(page.locator("[data-article-offer] + h2")).toHaveCount(1);
      await expect(page.locator("h2 ~ [data-article-offer]")).toHaveCount(0);
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("shows the path to it on one line, on a phone too, and the path leads back to the blog", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/blog/outlook-crm-integration"));

      const path = page.getByRole("navigation", { name: "Breadcrumb", exact: true });
      await expect(path.getByRole("listitem")).toHaveCount(3);
      expect((await path.boundingBox())!.height).toBeLessThan(24);

      await path.getByRole("link", { name: "Blog", exact: true }).click();
      await expect(page).toHaveURL(publicUrlPattern("/blog$"));
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("long text", () => {
  test("is set in 16/28 without tracking and in lines of about 75 characters, in lists too", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const path of ["/blog/ai-crm", "/privacy", "/docs/app-records"]) {
        await page.goto(publicPath(path));
        for (const part of ["p", "ul > li"]) {
          const text = page.locator(`main .prose > ${part}`).first();
          await expect(text, `${path}, ${part}`).toHaveCSS("font-size", "16px");
          await expect(text, `${path}, ${part}`).toHaveCSS("line-height", "28px");
          await expect(text, `${path}, ${part}`).toHaveCSS("letter-spacing", "normal");
          expect((await text.boundingBox())!.width, `${path}, ${part}`).toBeLessThan(610);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("headings of the documentation", () => {
  test("get smaller from the third to the fourth level on every width", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(publicPath("/docs/mcp"));
        await expect(page.locator("main .prose > h3").first(), `${width}`).toHaveCSS("font-size", "18px");
        await expect(page.locator("main .prose > h4").first(), `${width}`).toHaveCSS("font-size", "16px");
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("API overview", () => {
  test("shows every name in full on a phone", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const groups = page.locator("main details[id]");
      const names = page.locator('main a[href*="/docs/openapi/"] h3');
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(publicPath("/docs/openapi"));
        await groups.evaluateAll((all) => all.forEach((group) => group.setAttribute("open", "")));
        await expect(names.last()).toBeVisible();
        expect(await names.count()).toBeGreaterThan(100);
        const cut = await names.evaluateAll((all) =>
          all.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent),
        );
        expect(cut, `${width}`).toEqual([]);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("long addresses and code names", () => {
  test("stay inside the column of a long text on a phone", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const path of ["/privacy", "/docs/webhooks", "/docs/mcp"]) {
          await page.goto(publicPath(path));
          const cut = await page
            .locator("main .prose")
            .first()
            .evaluate((text) =>
              [...text.querySelectorAll("a, code")]
                .filter((part) => !part.closest("pre, table"))
                .filter((part) => part.getBoundingClientRect().right > text.getBoundingClientRect().right + 1)
                .map((part) => part.textContent),
            );
          expect(cut, `${path} at ${width}`).toEqual([]);
        }
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("prompts and code in a text", () => {
  test("on a phone a prompt wraps beside its copy button, and code scrolls and fades out where it is cut", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const prompts = page.locator('main figure[data-language="text"]');
      const code = page.locator('main figure[data-language="json"]').first().getByRole("region");
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const path of ["/for/real-estate", "/features/sales", "/docs/webhooks"]) {
          await page.goto(publicPath(path));
          await expect(prompts.first().locator("code")).toHaveCSS("font-size", "14px");
          const cut = await prompts.evaluateAll((boxes) =>
            boxes
              .filter((box) => {
                const button = box.querySelector("button")!.getBoundingClientRect();
                const words = [...box.querySelectorAll(".line > span")].flatMap((line) => {
                  const text = line.firstChild!;
                  return [...text.textContent!.matchAll(/\S+/g)].map((word) => {
                    const range = document.createRange();
                    range.setStart(text, word.index);
                    range.setEnd(text, word.index + word[0].length);
                    return range.getBoundingClientRect();
                  });
                });
                return words.some((word) => word.right > button.left);
              })
              .map((box) => box.textContent),
          );
          expect(cut, `${path} at ${width}`).toEqual([]);
        }
        expect(await code.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeGreaterThan(0);
        await expect(code).toHaveCSS("mask-image", /to right/);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("tables in a text", () => {
  test("show three columns side by side on a phone where the words allow it", async ({ browser }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      for (const path of ["/for/financial-advisors", "/features/sales", "/blog/lead-generation"]) {
        await page.goto(publicPath(path));
        const whole = await page
          .locator("main table")
          .evaluateAll(
            (tables) =>
              tables
                .filter((table) => table.querySelectorAll("thead th").length === 3)
                .filter((table) => table.getBoundingClientRect().width <= table.parentElement!.clientWidth + 1).length,
          );
        expect(whole, path).toBeGreaterThan(0);
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("contents of a long page", () => {
  test("open below the title on a phone and lead to a section, and stand beside the text on a wide screen", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      const line = page.locator("main details").filter({ has: page.locator("summary", { hasText: "On this page" }) });
      const beside = page.locator('main aside a[href^="#"]');
      for (const path of [
        "/blog/ai-crm",
        "/features/sales",
        "/features/pipeline",
        "/compare/attio-alternative",
        "/for/real-estate",
        "/for/smb",
        "/docs/webhooks",
      ]) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(publicPath(path));
        const links = line.getByRole("link");
        await expect(line, path).toHaveCount(1);
        await expect(links, path).toHaveCount(0);

        await line.locator("summary").click();
        await expect(links.first(), path).toBeVisible();
        expect(await links.count(), path).toBe(await beside.count());

        const target = links.nth(2);
        const section = await target.getAttribute("href");
        await target.click();
        await expect(page, path).toHaveURL(publicUrlPattern(`${path}#.+$`));
        await expect(page.locator(`[id="${decodeURIComponent(section!.slice(1))}"]`), path).toBeInViewport();

        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(line, path).toBeHidden();
        await expect(beside.first(), path).toBeVisible();
      }
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("pricing comparison table", () => {
  test("keeps its groups closed on a phone, opens them on a tap and shows every plan inside", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(publicPath("/pricing"));
      const groups = page.locator("#compare [data-comparison-mobile] > details");
      expect(await groups.count()).toBeGreaterThan(3);
      await expect(page.locator("#compare dl").filter({ visible: true })).toHaveCount(0);

      const group = groups.filter({ has: page.locator("summary", { hasText: "Messaging" }) });
      await group.locator("summary").click();
      const plans = group.locator("dl").first().locator("dt");
      await expect(plans).toHaveText(["Free", "Starter", "Pro", "Business", "Max", "Enterprise"]);
      await expect(plans.last()).toBeVisible();
      await expect(groups.locator("dl").filter({ visible: true })).toHaveCount(await group.locator("dl").count());

      await group.locator("summary").click();
      await expect(plans.first()).toBeHidden();
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });

  test("keeps the featured header cell square and opaque so pinned rows never show past its rounded frame", async ({
    browser,
  }, testInfo) => {
    const visitor = await anonymous(browser, testInfo);
    try {
      const { page } = visitor;
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(publicPath("/pricing"));
      const featured = page.locator("#compare thead th[data-comparison-featured]");
      await expect(featured).toHaveText("Pro");

      const cell = await featured.evaluate((element) => {
        const style = getComputedStyle(element);
        const frame = element.firstElementChild ? getComputedStyle(element.firstElementChild) : null;
        const probe = document.createElement("canvas").getContext("2d")!;
        probe.fillStyle = style.backgroundColor;
        probe.fillRect(0, 0, 1, 1);
        return {
          alpha: probe.getImageData(0, 0, 1, 1).data[3],
          cellRadius: style.borderTopLeftRadius,
          frameRounded: Boolean(frame && frame.borderTopLeftRadius !== "0px"),
        };
      });
      expect(cell).toEqual({ alpha: 255, cellRadius: "0px", frameRounded: true });
      expect(visitor.errors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test("the footer no longer links the Open Source Alternatives listing", async ({ page }) => {
  await page.goto(publicPath("/contact"));
  await expect(page.locator("footer")).toBeVisible();
  await expect(page.locator('a[href^="https://www.opensourcealternatives.to"]')).toHaveCount(0);
});
