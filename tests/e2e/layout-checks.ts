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

/**
 * Every control of the scope that a frame around it, or the window, cuts at the side. A frame that scrolls sideways is
 * a way to get there, unless the controls have to be in view without it.
 */
export async function cutControls(scope: Locator, { mayScroll = true } = {}): Promise<string[]> {
  return scope.evaluate((root, mayScroll) => {
    const isCut = (control: Element) => {
      const { left, right, width, height } = control.getBoundingClientRect();
      if (width <= 1 || height <= 1) return false;
      for (let frame = control.parentElement; frame; frame = frame.parentElement) {
        const { overflowX } = getComputedStyle(frame);
        if (mayScroll && /(auto|scroll)/u.test(overflowX)) return false;
        const edge = frame.getBoundingClientRect();
        if (overflowX !== "visible" && (left < edge.left - 1 || right > edge.right + 1)) return true;
      }
      return left < -1 || right > document.documentElement.clientWidth + 1;
    };
    return [...root.querySelectorAll(":is(a[href], button, input, select, textarea):not([aria-hidden=true])")]
      .filter(isCut)
      .map(
        (control) =>
          control.getAttribute("aria-label") || control.textContent || control.id || control.outerHTML.slice(0, 160),
      );
  }, mayScroll);
}

/**
 * Text in the scope's phone rows that leaves its row at the side, and names that run under the status beside them. A
 * chip keeps its text on one line and ends it with dots, so the chip itself counts.
 */
export async function spilledRowText(scope: Locator): Promise<string[]> {
  return scope.evaluate((root) => {
    const frameOf = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const spilled = new Set<string>();
    for (const title of root.querySelectorAll("[data-phone-row-title]")) {
      const row = title.closest("[data-row-id]")!;
      const { left, right } = row.getBoundingClientRect();
      const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const frame = text.parentElement!.closest('[data-slot="badge"]')?.getBoundingClientRect() ?? frameOf(text);
        const leaves = frame.left < left || frame.right > right;
        if (leaves && !text.parentElement!.closest(".sr-only")) spilled.add((text.textContent ?? "").slice(0, 60));
      }
      const status = title.parentElement!.querySelector("[data-phone-row-status]");
      if (status && frameOf(title).right > status.getBoundingClientRect().left)
        spilled.add(`${(title.textContent ?? "").slice(0, 60)}, under its status`);
    }
    return [...spilled];
  });
}

/**
 * Text and controls of the row or card around a button that stand under that button. Of a chip its frame counts, because
 * the text goes on behind the dots at its end.
 */
export async function coveredBy(button: Locator): Promise<string[]> {
  return button.evaluate((element) => {
    const area = element.closest("[data-item-actions]");
    if (!area) throw new Error("The button belongs to no row and no card");
    const box = element.getBoundingClientRect();
    const meets = (other: DOMRect) =>
      Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
      Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1;
    const covered: string[] = [];
    const texts = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      if (!text.data.trim() || element.contains(text) || text.parentElement!.closest(".sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const chip = text.parentElement!.closest('[data-slot="badge"]');
      if ([...(chip ?? range).getClientRects()].some(meets)) covered.push(text.data.slice(0, 60));
    }
    for (const control of area.querySelectorAll('button, input, select, textarea, [role="switch"], img, svg')) {
      const opensTheRow = control.parentElement === area && !control.textContent?.trim();
      if (opensTheRow || element.contains(control) || control.contains(element)) continue;
      if (meets(control.getBoundingClientRect()))
        covered.push(control.getAttribute("aria-label") ?? control.outerHTML.slice(0, 120));
    }
    return covered;
  });
}

/** The words in these parts of the page that go on in the next line, with a hyphen or without one. */
export async function brokenWords(parts: Locator): Promise<string[]> {
  return parts.evaluateAll((elements) =>
    elements.flatMap((element) => {
      const broken: string[] = [];
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        for (const { 0: word, index } of text.data.matchAll(/[\p{L}\p{N}]+/gu)) {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) broken.push(word);
        }
      }
      return broken;
    }),
  );
}

/** The least width and height a pointer has to hit, in CSS pixels (WCAG 2.5.8). */
const LEAST_TARGET = 24;

/**
 * A line between two columns can only be as wide as the space between them, and the name of a record is a shortcut to
 * what a click anywhere else on its row does.
 */
const REACHED_OTHERWISE = '[data-slot="column-resize-handle"], a[data-row-open]';

/**
 * Counts the links, buttons and boxes in view and names those that take a click in less than 24 by 24 px, the invisible
 * area counted in. What stands on the edge of a list, or under the head that stays in place there, and comes into view by
 * scrolling on is left out.
 */
export async function smallTargets(scope: Locator): Promise<{ measured: number; small: string[] }> {
  return scope.evaluate(
    (root, { least, reachedOtherwise }) => {
      const reach = least / 2 - 1;
      const sizeOf = (control: Element) => {
        const { left, top, width, height } = control.getBoundingClientRect();
        return { width, height, x: left + width / 2, y: top + height / 2 };
      };
      const takes = (control: Element, x: number, y: number) =>
        Boolean(control.contains(document.elementFromPoint(x, y)));
      const isUnderHead = (control: Element, x: number, y: number) => {
        let head = document.elementFromPoint(x, y);
        while (head && getComputedStyle(head).position !== "sticky") head = head.parentElement;
        return Boolean(head && !head.contains(control));
      };
      const isScrolledOut = (control: Element) => {
        const { x, y } = sizeOf(control);
        for (let frame = control.parentElement; frame; frame = frame.parentElement) {
          if (!/(auto|scroll)/u.test(getComputedStyle(frame).overflowY)) continue;
          const { top, bottom } = frame.getBoundingClientRect();
          const isCutAtTop = y - reach < top || isUnderHead(control, x, y - reach);
          const isAtEnd = frame.scrollTop + frame.clientHeight >= frame.scrollHeight - 1;
          if ((isCutAtTop && frame.scrollTop > 0) || (y + reach > bottom && !isAtEnd)) return true;
        }
        return false;
      };
      const inView = [...root.querySelectorAll("a[href], button, [role=button]")].filter((control) => {
        const { width, height, x, y } = sizeOf(control);
        const isShown = width > 1 && height > 1 && takes(control, x, y) && !isScrolledOut(control);
        return isShown && !control.matches(reachedOtherwise);
      });
      const small = inView.filter((control) => {
        const { width, height, x, y } = sizeOf(control);
        const edges = [
          [x - reach, y],
          [x + reach, y],
          [x, y - reach],
          [x, y + reach],
        ];
        return Math.min(width, height) < least && !edges.every(([left, top]) => takes(control, left, top));
      });
      const described = (control: Element) => {
        const { width, height } = sizeOf(control);
        return `${control.getAttribute("aria-label") || control.textContent} ${Math.round(width)}x${Math.round(height)}`;
      };
      return { measured: inView.length, small: small.map(described) };
    },
    { least: LEAST_TARGET, reachedOtherwise: REACHED_OTHERWISE },
  );
}

const TAKES_THE_KEYBOARD =
  "a[href], button, summary, input, select, textarea, [contenteditable=true], [tabindex]:not([tabindex='-1'])";

/**
 * Every control of the scope that does not show exactly one whole mark when the keyboard reaches it, going down the page
 * and back up; the scope can also be one control. The mark is a line around the control itself or around the surface it
 * stands for. It is not whole when a box around it cuts it, unless the control is larger than that box, or when something
 * else lies on an edge that is in view. A line around an inline element that holds a box counts as none: browsers report
 * it, but do not paint it. The control, or the surface of an invisible one, is scrolled into view first, because browsers
 * leave alone what is partly in view sideways. A tab that its list has handed the focus to is reached once more, because
 * after a click with the mouse that does not count as the keyboard. Parts of a chart or a graph are left out, they draw a
 * stroke of their own.
 */
export async function unclearKeyboardMarks(scope: Locator): Promise<{ reached: number; unclear: string[] }> {
  return scope.evaluate((root, takesTheKeyboard) => {
    const lineWidth = (element: Element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      return outlineStyle === "none" ? 0 : Number.parseFloat(outlineWidth);
    };
    const withLine = () => [...document.body.querySelectorAll("*")].filter((element) => lineWidth(element) > 0);
    const isPainted = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      const holdsBox = [...element.children].some(
        (child) => !/^(?:inline|contents|none)/u.test(getComputedStyle(child).display),
      );
      return width > 1 && height > 1 && !(getComputedStyle(element).display === "inline" && holdsBox);
    };
    const cutBy = (element: Element) => {
      const reach = Number.parseFloat(getComputedStyle(element).outlineOffset) + lineWidth(element) - 0.5;
      const box = element.getBoundingClientRect();
      for (let above = element.parentElement; above && above !== document.body; above = above.parentElement) {
        const frame = above.getBoundingClientRect();
        const { overflowX, overflowY } = getComputedStyle(above);
        const across = box.left - reach < frame.left || box.right + reach > frame.right;
        const down = box.top - reach < frame.top || box.bottom + reach > frame.bottom;
        if (overflowX !== "visible" && across && box.width <= frame.width + 1) return above;
        if (overflowY !== "visible" && down && box.height <= frame.height + 1) return above;
      }
      return null;
    };
    const isInView = (element: Element, x: number, y: number) => {
      for (let above = element.parentElement; above && above !== document.body; above = above.parentElement) {
        const { left, top, right, bottom } = above.getBoundingClientRect();
        const { overflowX, overflowY } = getComputedStyle(above);
        if (overflowX !== "visible" && (x < left || x > right)) return false;
        if (overflowY !== "visible" && (y < top || y > bottom)) return false;
      }
      return true;
    };
    const paintsAt = (element: Element, x: number, y: number) => {
      const { backgroundColor, backgroundImage } = getComputedStyle(element);
      const { left, top, right, bottom } = element.getBoundingClientRect();
      const isInside = x >= left && x <= right && y >= top && y <= bottom;
      return isInside && (backgroundImage !== "none" || !/[,/] ?0\)$/u.test(backgroundColor));
    };
    const coveredBy = (element: Element) => {
      const box = element.getBoundingClientRect();
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      for (const [left, top] of [
        [box.left + 1, y],
        [box.right - 1, y],
        [x, box.top + 1],
        [x, box.bottom - 1],
      ]) {
        if (!isInView(element, left, top)) continue;
        let above = document.elementFromPoint(left, top);
        if (element.parentElement?.contains(above)) continue;
        for (; above && !above.contains(element); above = above.parentElement)
          if (paintsAt(above, left, top)) return above;
      }
      return null;
    };
    const described = (element: Element) =>
      `<${element.tagName.toLowerCase()} class="${(element.getAttribute("class") ?? "").slice(0, 80)}">`;
    const problemOf = (marks: Element[]) => {
      if (marks.length !== 1) return [`${marks.length} marks`, ...marks.map(described)].join(" ");
      const [cutting, covering] = [cutBy(marks[0]), coveredBy(marks[0])];
      if (cutting) return `cut by ${described(cutting)}`;
      return covering && `covered by ${described(covering)}`;
    };

    (document.activeElement as HTMLElement | null)?.blur();
    const atRest = new Set(withLine());
    const controls = [root, ...root.querySelectorAll(takesTheKeyboard)].filter(
      (control): control is HTMLElement =>
        control instanceof HTMLElement && control.matches(takesTheKeyboard) && control.tabIndex >= 0,
    );
    const reached = new Set<Element>();
    const unclear = new Set<string>();
    for (const control of [...controls, ...controls.toReversed()]) {
      if (document.activeElement === control) control.blur();
      control.focus({ focusVisible: true } as FocusOptions);
      if (document.activeElement !== control) continue;
      reached.add(control);
      for (const change of document.getAnimations()) if (change instanceof CSSTransition) change.finish();
      const marks = withLine().filter((element) => !atRest.has(element) && isPainted(element));
      const shown = control.getBoundingClientRect().width > 1 ? control : marks[0];
      shown?.scrollIntoView({ block: "nearest", inline: "nearest" });
      const problem = problemOf(marks);
      const name = control.getAttribute("aria-label") || control.textContent || control.id;
      if (problem) unclear.add(`${name.slice(0, 60)}: ${problem}`);
    }
    return { reached: reached.size, unclear: [...unclear] };
  }, TAKES_THE_KEYBOARD);
}
