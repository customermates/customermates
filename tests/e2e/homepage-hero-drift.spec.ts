import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { e2eAppMode, expectHydrated } from "./workspace-switching";

test.skip(e2eAppMode() !== "cloud", "The marketing homepage exists in the managed cloud only");

const LOCALES = ["en", "de", "es", "fr", "it", "nl", "pl", "pt"] as const;
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;
const COLUMN_CLEARANCE_PX = 24;
const SAMPLES = 40;

type Box = { left: number; top: number; right: number; bottom: number };
type LabelAt = { tile: string; fraction: number; label: Box; hero: Box; column: Box[] } | null;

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
    const column = document.querySelector("[data-homepage-hero] h1")?.parentElement;
    if (!heroBox || !column) return null;
    const outline = (rect: DOMRect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    const painted = [column, ...column.querySelectorAll<HTMLElement>("*")].filter((node) => {
      const style = getComputedStyle(node);
      const ownText = [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());
      return (
        node !== column &&
        style.visibility !== "hidden" &&
        (ownText ||
          style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
          parseFloat(style.borderTopWidth) > 0 ||
          node instanceof SVGElement)
      );
    });
    return {
      label: {
        left: box.left + left * scale,
        top: box.top + top * scale,
        right: box.left + (left + width) * scale,
        bottom: box.top + (top + height) * scale,
      },
      hero: outline(heroBox),
      column: painted.map((node) => outline(node.getBoundingClientRect())).filter((rect) => rect.right > rect.left),
    };
  }, tile);
  await page.mouse.move(0, 0);
  return measured ? { tile, fraction, ...measured } : null;
}

for (const viewport of VIEWPORTS) {
  test(`at ${viewport.width}px every drifting app label stays inside the hero and clear of the headline in every language`, async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "The app tiles drift only on wide screens");
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport, reducedMotion: "no-preference" });
    const page = await context.newPage();
    const problems: string[] = [];
    try {
      for (const locale of LOCALES) {
        await page.goto(`/${locale}`);
        const tiles = page.locator("[data-homepage-drift-tile]");
        await expect(tiles).toHaveCount(4);
        await expectHydrated(tiles.first());
        await page.addStyleTag({ content: ".homepage-drift-tile, .homepage-drift-tile::after { transition: none !important; }" });
        for (const tile of ["chatgpt", "claude", "linkedin", "whatsapp"]) {
          let hovered = 0;
          for (let sample = 0; sample <= SAMPLES; sample += 1) {
            const at = await hoveredLabel(page, tile, sample / SAMPLES);
            if (!at) continue;
            hovered += 1;
            const where = `${locale} ${tile} at ${Math.round(at.fraction * 100)}% of its drift`;
            if (at.label.bottom > at.hero.bottom || at.label.top < at.hero.top)
              problems.push(`${where}: label ${Math.round(at.label.top)}-${Math.round(at.label.bottom)} leaves the hero ${Math.round(at.hero.top)}-${Math.round(at.hero.bottom)}`);
            if (at.label.left < at.hero.left || at.label.right > at.hero.right)
              problems.push(`${where}: label ${Math.round(at.label.left)}-${Math.round(at.label.right)} leaves the page`);
            const gaps = at.column
              .filter((box) => at.label.bottom > box.top && at.label.top < box.bottom)
              .map((box) =>
                at.label.right <= box.left
                  ? box.left - at.label.right
                  : at.label.left >= box.right
                    ? at.label.left - box.right
                    : -1,
              );
            const gap = Math.min(Infinity, ...gaps);
            if (gap < COLUMN_CLEARANCE_PX)
              problems.push(`${where}: label is ${Math.round(gap)}px from the headline column`);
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
