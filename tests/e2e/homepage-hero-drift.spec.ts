import type { Page } from "@playwright/test";

import { marketingLocalesForPath } from "../../i18n/locale-registry";

import { expect, test } from "./fixtures";
import { e2eAppMode, expectHydrated } from "./workspace-switching";

test.skip(e2eAppMode() !== "cloud", "The marketing homepage exists in the managed cloud only");

const LOCALES = marketingLocalesForPath("/");
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;
const COLUMN_CLEARANCE_PX = 24;
const SAMPLES = 25;

type Box = { left: number; top: number; right: number; bottom: number };
type LabelAt = { name: string; fraction: number; tile: Box; label: Box; hero: Box; column: Box } | null;

async function pauseDriftAt(page: Page, tile: string, fraction: number) {
  return page.evaluate(
    ({ tile, fraction }) => {
      const element = document.querySelector<HTMLElement>(`[data-drift="${tile}"]`);
      const animation = element?.getAnimations().find((entry) => entry instanceof CSSAnimation);
      if (!element || !animation) throw new Error(`no drift animation on ${tile}`);
      const timing = animation.effect?.getComputedTiming();
      const duration = Number(timing?.duration);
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

async function hoveredLabel(page: Page, tile: string, fraction: number): Promise<LabelAt> {
  const point = await pauseDriftAt(page, tile, fraction);
  if (!point) return null;
  await page.mouse.move(point.x, point.y);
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
    const heroBox = element.parentElement?.getBoundingClientRect();
    const column = document.querySelector("[data-homepage-hero] h1")?.parentElement?.getBoundingClientRect();
    if (!heroBox || !column) return null;
    const outline = (rect: DOMRect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    return {
      tile: outline(box),
      label: {
        left: box.left + left * scale,
        top: box.top + top * scale,
        right: box.left + (left + width) * scale,
        bottom: box.top + (top + height) * scale,
      },
      hero: outline(heroBox),
      column: outline(column),
    };
  }, tile);
  await page.mouse.move(0, 0);
  return measured ? { name: tile, fraction, ...measured } : null;
}

for (const viewport of VIEWPORTS) {
  test(`at ${viewport.width}px every drifting app label stays inside the hero and clear of the headline in every language`, async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "The app tiles drift only on wide screens");
    test.setTimeout(600_000);
    const context = await browser.newContext({ viewport, reducedMotion: "no-preference" });
    await context.route(
      (url) => !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol),
      (route) => route.abort("blockedbyclient"),
    );
    const page = await context.newPage();
    const problems: string[] = [];
    try {
      for (const locale of LOCALES) {
        await page.goto(`/${locale}`);
        const tiles = page.locator("[data-homepage-drift-tile]");
        await expect(tiles).toHaveCount(4);
        await expectHydrated(tiles.first());
        await page.evaluate(() => {
          const style = document.createElement("style");
          style.textContent = ".homepage-drift-tile, .homepage-drift-tile::after { transition: none !important; }";
          document.head.append(style);
        });
        for (const tile of ["chatgpt", "claude", "linkedin", "whatsapp"]) {
          let hovered = 0;
          for (let sample = 0; sample <= SAMPLES; sample += 1) {
            const at = await hoveredLabel(page, tile, Math.min(sample / SAMPLES, 0.999));
            if (!at) continue;
            hovered += 1;
            const where = `${locale} ${tile} at ${Math.round(at.fraction * 100)}% of its drift`;
            if (at.label.bottom > at.hero.bottom || at.label.top < at.hero.top)
              problems.push(`${where}: label ${Math.round(at.label.top)}-${Math.round(at.label.bottom)} leaves the hero ${Math.round(at.hero.top)}-${Math.round(at.hero.bottom)}`);
            if (at.label.left < at.hero.left || at.label.right > at.hero.right)
              problems.push(`${where}: label ${Math.round(at.label.left)}-${Math.round(at.label.right)} leaves the page`);
            const leftOfColumn = at.tile.right <= at.column.left;
            const reachesTowardColumn = leftOfColumn ? at.label.right > at.tile.right : at.label.left < at.tile.left;
            const labelGap = leftOfColumn ? at.column.left - at.label.right : at.label.left - at.column.right;
            if (reachesTowardColumn && labelGap < COLUMN_CLEARANCE_PX)
              problems.push(`${where}: label is ${Math.round(labelGap)}px from the headline column`);
          }
          expect(hovered, `${locale} ${tile} can be hovered during its drift`).toBeGreaterThan(SAMPLES / 2);
        }
      }
      expect(problems).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
