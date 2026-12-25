import type { Page, Request, Response } from "@playwright/test";

import { expect } from "./fixtures";
import { invokesServerAction } from "./server-actions";

export function isRefreshOf(page: Page, request: Request) {
  const headers = request.headers();
  return (
    request.method() === "GET" &&
    headers["rsc"] === "1" &&
    !headers["next-router-prefetch"] &&
    new URL(request.url()).pathname === new URL(page.url()).pathname
  );
}

/**
 * Resolves once the next request that `matches` has ended. Chromium reports some requests whose answer the page did
 * receive as failed (`net::ERR_ABORTED`), not as finished, so both events count.
 */
export async function requestEnd(page: Page, matches: (request: Request) => boolean) {
  await Promise.race([page.waitForEvent("requestfinished", matches), page.waitForEvent("requestfailed", matches)]);
}

/**
 * Follows the refreshes of a page's server data (`router.refresh()` after a saved change) from the moment it is
 * called. Leaving or reloading the page while such a refresh is open makes Firefox abort the navigation, so a test
 * waits for `settledAfter` before it does. The events are taken in the order the browser sends them; no clock of the
 * browser is compared with the test's own.
 */
export function trackPageRefreshes(page: Page) {
  const open = new Set<Request>();
  const onRefresh: Array<() => void> = [];
  page.on("request", (request) => {
    if (!isRefreshOf(page, request)) return;
    open.add(request);
    for (const listener of onRefresh) listener();
  });
  page.on("requestfinished", (request) => open.delete(request));
  page.on("requestfailed", (request) => open.delete(request));

  return {
    /**
     * Call before the click that runs one of the server actions `ids`. The returned `settled` resolves once that
     * action has answered, the page has asked for a refresh after it, and no refresh of the page is still open.
     */
    afterAction(ids: ReadonlySet<string>) {
      let answered = false;
      let refreshed = false;
      const listener = () => {
        if (answered) refreshed = true;
      };
      const onResponse = (response: Response) => {
        if (invokesServerAction(response.request(), ids)) answered = true;
      };
      onRefresh.push(listener);
      page.on("response", onResponse);
      return {
        settled: async () => {
          await expect.poll(() => refreshed && open.size === 0).toBe(true);
          onRefresh.splice(onRefresh.indexOf(listener), 1);
          page.off("response", onResponse);
        },
      };
    },
  };
}
