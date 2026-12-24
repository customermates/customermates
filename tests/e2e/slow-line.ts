import type { Page } from "@playwright/test";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { expect } from "./fixtures";
import { invokesServerAction, serverActionIds } from "./server-actions";

const NEXT_PAGE_COMES_AFTER_MS = 1_500;
const NOTE = "seen-instead-of-the-old-page";

/** Notes in the browser what was on the screen in place of the old page, however briefly. The note outlives the page. */
function watchOldPage(page: Page) {
  return page.evaluate(
    ({ errorTitle, note }) => {
      const title = () =>
        [...document.querySelectorAll("h1")]
          .filter((heading) => heading.checkVisibility())
          .map((heading) => heading.textContent)
          .join(", ");
      let oldTitle: string | undefined;
      const look = () => {
        const seen = title();
        if (!seen.includes(errorTitle) && seen === (oldTitle ?? seen)) return;
        sessionStorage.setItem(note, seen || "a page without a title");
      };
      window.addEventListener("beforeunload", () => {
        oldTitle = title();
      });
      new MutationObserver(look).observe(document, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
    },
    { errorTitle: englishMessages.ErrorCard.title, note: NOTE },
  );
}

/** What is left of an action's answer once the browser has cut it off: its result, without the page sent behind it. */
function upToTheResult(answer: string) {
  const row = /"a":"\$@([0-9a-f]+)"/.exec(answer)?.[1];
  const result = row ? new RegExp(`^${row}:.*\\n`, "m").exec(answer) : null;
  if (!result) throw new Error("The answer of the action names no result");
  return answer.slice(0, result.index + result[0].length);
}

/**
 * Holds back the scripts that the page at `path` asks for only once it runs, so that they are still on their way when
 * it is left. Call it before opening the page.
 */
export async function holdLateScripts(page: Page, path: string) {
  const firstScripts = await (await page.request.get(path)).text();
  const held: string[] = [];
  await page.route("**/_next/static/chunks/**", async (route) => {
    const file = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    if (firstScripts.includes(file)) await route.fallback();
    else held.push(file);
  });
  return held;
}

/**
 * Puts an open page on a slow line right before the app leaves it: the next page comes late, and of the answer of
 * `action` only the result arrives, as when the browser cuts it off for leaving. The returned check fails if anything
 * but the old page was to be seen in between, such as the error page. Its heading tells the old page, so that has to be
 * there first; behind an open sheet it has no role, so it is looked up by its tag.
 */
export async function leaveOnASlowLine(page: Page, action?: { file: string; name: string }) {
  const ids = action ? serverActionIds(action.file, action.name) : new Set<string>();
  let cutOff = 0;
  let left = false;
  await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible();
  await watchOldPage(page);
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (invokesServerAction(request, ids)) {
      const response = await route.fetch();
      const answer = await response.text();
      const body = upToTheResult(answer);
      cutOff += answer.length - body.length;
      await route.fulfill({ response, body });
      return;
    }
    if (left || !request.isNavigationRequest()) {
      await route.fallback();
      return;
    }
    left = true;
    await new Promise((resolve) => setTimeout(resolve, NEXT_PAGE_COMES_AFTER_MS));
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await route.fallback();
  });

  return async function expectOldPageStayed() {
    expect(left).toBe(true);
    if (action) expect(cutOff).toBeGreaterThan(0);
    expect(await page.evaluate((note) => sessionStorage.getItem(note), NOTE)).toBeNull();
  };
}
