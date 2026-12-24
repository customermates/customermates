"use client";

import { useLayoutEffect, useRef } from "react";

const positionByVisit = new Map<string, number>();

function visitOf(pathname: string): string | undefined {
  const { navigation } = window as Window & { navigation?: { currentEntry?: { key: string } | null } };
  const historyEntry = navigation?.currentEntry?.key;
  return historyEntry && `${historyEntry} ${pathname}`;
}

function linkedSection(): HTMLElement | null {
  const id = window.location.hash.slice(1);

  try {
    return document.getElementById(decodeURIComponent(id));
  } catch {
    return document.getElementById(id);
  }
}

export function useReadingPosition(pathname: string, findScrollport: () => HTMLElement | null) {
  const shownPathname = useRef<string | null>(null);
  const shownVisit = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    if (shownPathname.current === pathname) return;
    const scrollport = findScrollport();
    if (!scrollport) return;

    shownVisit.current = visitOf(pathname);
    const leftAt = shownVisit.current ? positionByVisit.get(shownVisit.current) : undefined;
    if (leftAt !== undefined || shownPathname.current !== null)
      scrollport.scrollTo({ behavior: "instant", top: leftAt ?? 0 });
    shownPathname.current = pathname;
    if (leftAt === undefined && scrollport.scrollTop === 0) linkedSection()?.scrollIntoView({ behavior: "instant" });
    if (shownVisit.current) positionByVisit.set(shownVisit.current, scrollport.scrollTop);
  }, [pathname, findScrollport]);

  return function rememberPosition(event: React.UIEvent) {
    const scrollport = findScrollport();
    if (!scrollport || event.target !== scrollport) return;

    for (const visit of [shownVisit.current, visitOf(pathname)])
      if (visit) positionByVisit.set(visit, scrollport.scrollTop);
  };
}
