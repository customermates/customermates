import type { Locator, Page } from "@playwright/test";

export const LAYOUT_VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1280, height: 600 },
];

export type SidewaysOverflow = { scroll: number; wide: string[] };

export async function sidewaysOverflow(
  page: Page,
  { within = "body", includeClipped = false }: { within?: string; includeClipped?: boolean } = {},
): Promise<SidewaysOverflow> {
  return page.evaluate(
    ({ within, includeClipped }) => {
      const width = document.documentElement.clientWidth;
      const hidden = (element: Element) => {
        for (let node: Element | null = element; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.visibility === "hidden" || style.display === "none") return true;
          if (!includeClipped && node !== element && /(hidden|auto|scroll|clip)/u.test(style.overflowX)) return true;
        }
        return false;
      };
      const wide = [...document.querySelectorAll<HTMLElement>(`${within} *`)]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && (box.right > width + 1 || box.left < -1) && !hidden(element);
        })
        .map((element) => `${element.tagName.toLowerCase()}#${element.id}.${String(element.className).slice(0, 80)}`)
        .slice(0, 5);
      return { scroll: document.documentElement.scrollWidth - width, wide };
    },
    { within, includeClipped },
  );
}

/**
 * Whether a finger or a wheel reaches the element: the first frame around it with more content than room scrolls.
 * Playwright's own scrolling also moves a frame that hides its overflow, so a click does not prove this.
 */
export async function canBeScrolledTo(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    for (let frame = element.parentElement; frame; frame = frame.parentElement) {
      if (frame.scrollHeight <= frame.clientHeight + 1) continue;
      const { overflowY } = getComputedStyle(frame);
      if (/(auto|scroll)/u.test(overflowY)) return true;
      if (/(hidden|clip)/u.test(overflowY)) return false;
    }
    return true;
  });
}

/** The least width and height a pointer has to hit, in CSS pixels (WCAG 2.5.8). */
const LEAST_TARGET = 24;

/**
 * A line between two columns can only be as wide as the space between them, and the name of a record is a shortcut to
 * what a click anywhere else on its row does.
 */
const REACHED_OTHERWISE = '[data-slot="column-resize-handle"], a[data-row-open]';

/** Every link, button and box in view that takes a click in less than 24 by 24 px, the invisible area counted in. */
export async function smallTargets(scope: Locator): Promise<string[]> {
  return scope.evaluate(
    (root, { least, reachedOtherwise }) => {
      const takes = (control: Element, x: number, y: number) =>
        Boolean(control.contains(document.elementFromPoint(x, y)));
      return [...root.querySelectorAll("a[href], button, [role=button]")]
        .filter((control) => {
          const box = control.getBoundingClientRect();
          if (box.width <= 1 || box.height <= 1 || Math.min(box.width, box.height) >= least) return false;
          const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
          if (!takes(control, x, y) || control.matches(reachedOtherwise)) return false;
          const reach = least / 2 - 1;
          return ![
            [x - reach, y],
            [x + reach, y],
            [x, y - reach],
            [x, y + reach],
          ].every(([left, top]) => takes(control, left, top));
        })
        .map((control) => {
          const { width, height } = control.getBoundingClientRect();
          return `${control.getAttribute("aria-label") || control.textContent} ${Math.round(width)}x${Math.round(height)}`;
        });
    },
    { least: LEAST_TARGET, reachedOtherwise: REACHED_OTHERWISE },
  );
}
