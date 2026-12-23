"use client";

import { useEffect, useRef } from "react";

export function useSectionLinkHistory(pathname: string) {
  const shownPage = useRef<{ path: string; routerState: unknown } | null>(null);

  useEffect(() => {
    shownPage.current = { path: window.location.pathname, routerState: window.history.state };
  }, [pathname]);

  useEffect(() => {
    function giveEntryItsPage(event: PopStateEvent) {
      if (event.state !== null || !shownPage.current) return;

      if (shownPage.current.path === window.location.pathname)
        window.history.replaceState(shownPage.current.routerState, "");
      else window.location.reload();
    }

    window.addEventListener("popstate", giveEntryItsPage);
    return () => window.removeEventListener("popstate", giveEntryItsPage);
  }, []);
}
