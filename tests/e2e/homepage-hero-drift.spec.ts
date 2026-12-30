import type { Browser, Page, TestInfo } from "@playwright/test";

import { marketingLocalesForPath } from "../../i18n/locale-registry";

import { publicPath } from "./app-paths";
import { cloudOnly, desktopOnly, expect, test } from "./fixtures";
import { anonymous } from "./view-sharing-helpers";
import { expectHydrated } from "./workspace-switching";

cloudOnly("The marketing homepage exists in the managed cloud only");

const LOCALES = marketingLocalesForPath("/");
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;
const TILES = ["chatgpt", "claude", "linkedin", "whatsapp"] as const;
const COLUMN_CLEARANCE_PX = 24;
const SAMPLES = 12;
const PAINTED_FRAMES = 30;

type Box = { left: number; top: number; right: number; bottom: number };
type LabelAt = { fraction: number; tile: Box; label: Box; hero: Box; column: Box };

async function pauseDriftAt(page: Page, tile: string, fraction: number) {
  return page.evaluate(
    ({ tile, fraction }) => {
      const element = document.querySelector<HTMLElement>(`[data-drift="${tile}"]`);
      const animation = element?.getAnimations().find((entry) => entry instanceof CSSAnimation);
      if (!element || !animation) throw new Error(`no drift animation on ${tile}`);
      const duration = Number(animation.effect?.getComputedTiming().duration);
      const delay = Number(animation.effect?.getTiming().delay ?? 0);
      animation.pause();
      animation.currentTime = (((fraction * duration + delay) % duration) + duration) % duration;
      const box = element.getBoundingClientRect();
      const hero = element.parentElement?.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const inside = hero && x > hero.left && x < hero.right && y > hero.top && y < hero.bottom;
      const target = inside ? document.elementFromPoint(x, y) : null;
      return target && element.contains(target) ? { x, y } : null;
    },
    { tile, fraction },
  );
}

async function hoveredLabel(page: Page, tile: string, fraction: number): Promise<LabelAt | null> {
  const point = await pauseDriftAt(page, tile, fraction);
  if (!point) return null;
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction((tile) => {
    const element = document.querySelector<HTMLElement>(`[data-drift="${tile}"]`);
    if (!element?.matches(":hover")) return true;
    const label = getComputedStyle(element, "::after");
    return getComputedStyle(element).scale === "1.08" && label.opacity === "1" && /^(none|0px)/u.test(label.translate);
  }, tile);
  const measured = await page.evaluate((tile) => {
    const element = document.querySelector<HTMLElement>(`[data-drift="${tile}"]`);
    if (!element?.matches(":hover")) return null;
    const label = getComputedStyle(element, "::after");
    const box = element.getBoundingClientRect();
    const scale = box.width / element.offsetWidth;
    const width = parseFloat(label.width);
    const height = parseFloat(label.height);
    const left = label.left === "auto" ? element.offsetWidth - parseFloat(label.right) - width : parseFloat(label.left);
    const top = label.top === "auto" ? element.offsetHeight - parseFloat(label.bottom) - height : parseFloat(label.top);
    const hero = element.parentElement?.getBoundingClientRect();
    const column = document.querySelector("[data-homepage-hero-column]")?.getBoundingClientRect();
    if (!hero || !column) return null;
    const outline = (rect: DOMRect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    return {
      tile: outline(box),
      label: {
        left: box.left + left * scale,
        top: box.top + top * scale,
        right: box.left + (left + width) * scale,
        bottom: box.top + (top + height) * scale,
      },
      hero: outline(hero),
      column: outline(column),
    };
  }, tile);
  await page.mouse.move(0, 0);
  return measured ? { fraction, ...measured } : null;
}

function labelProblems(where: string, at: LabelAt): string[] {
  const problems: string[] = [];
  const { label, hero, tile, column } = at;
  if (label.bottom > hero.bottom || label.top < hero.top)
    problems.push(`${where}: label ${Math.round(label.top)}-${Math.round(label.bottom)} leaves the hero`);
  if (label.left < hero.left || label.right > hero.right)
    problems.push(`${where}: label ${Math.round(label.left)}-${Math.round(label.right)} leaves the page`);
  const leftOfColumn = tile.right <= column.left;
  const reachesTowardColumn = leftOfColumn ? label.right > tile.right : label.left < tile.left;
  const gap = leftOfColumn ? column.left - label.right : label.left - column.right;
  if (reachesTowardColumn && gap < COLUMN_CLEARANCE_PX)
    problems.push(`${where}: label is ${Math.round(gap)}px from the headline column`);
  return problems;
}

/** Whether WebKit painted the moving home page; false when the page crashed under it. */
async function paintsHomepage(browser: Browser, testInfo: TestInfo): Promise<boolean> {
  const visitor = await anonymous(browser, testInfo);
  const { page } = visitor;
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
  });
  try {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(publicPath("/", LOCALES[0]));
    await page.evaluate(
      (frames) =>
        new Promise<void>((resolve) => {
          const paint = (left: number) => (left === 0 ? resolve() : requestAnimationFrame(() => paint(left - 1)));
          paint(frames);
        }),
      PAINTED_FRAMES,
    );
    return true;
  } catch (error) {
    if (!crashed) throw error;
    console.warn("WebKit crashed on a visit of the home page before the measurements");
    return false;
  } finally {
    await visitor.close();
  }
}

// On a new runner Playwright's Linux WebKit compiles its shaders on the first visit, which freezes or crashes the page;
// Safari does not. One visit fills the shader cache before anything is measured.
test.beforeAll(async ({ browser, browserName }, testInfo) => {
  if (browserName !== "webkit" || testInfo.project.use.isMobile) return;
  test.setTimeout(240_000);
  for (let visit = 0; visit < 3; visit += 1) if (await paintsHomepage(browser, testInfo)) return;
  throw new Error("WebKit crashed on every visit of the home page");
});

// One test per viewport and locale: each opens its own page, so the page calls never pile up in one WebKit page
// (it crashed after about 400 of them), and a failure names the locale.
for (const viewport of VIEWPORTS) {
  for (const locale of LOCALES) {
    test(`at ${viewport.width}px in ${locale} every drifting app label stays inside the hero and clear of the headline column`, async ({
      browser,
    }, testInfo) => {
      desktopOnly("The app tiles drift only on wide screens");
      test.setTimeout(240_000);
      const visitor = await anonymous(browser, testInfo);
      const problems: string[] = [];
      try {
        const { page } = visitor;
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.setViewportSize(viewport);
        await page.goto(publicPath("/", locale));
        const tiles = page.locator("[data-homepage-drift-tile]");
        await expect(tiles).toHaveCount(TILES.length);
        await expectHydrated(tiles.first());
        for (const tile of TILES) {
          let hovered = 0;
          for (let sample = 0; sample < SAMPLES; sample += 1) {
            const at = await hoveredLabel(page, tile, sample / SAMPLES);
            if (!at) continue;
            hovered += 1;
            problems.push(...labelProblems(`${tile} at ${Math.round(at.fraction * 100)}% of its drift`, at));
          }
          expect(hovered, `${tile} can be hovered during its drift`).toBeGreaterThan(SAMPLES / 2);
        }
        expect(problems).toEqual([]);
        expect(visitor.errors).toEqual([]);
      } finally {
        await visitor.close();
      }
    });
  }
}
