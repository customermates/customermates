import { use } from "react";

const STILL_HERE_AFTER_MS = 30_000;

let leaving = false;
let outdated = false;
let errorWaits = false;
let nextPage: Promise<void> | null = null;
let stopWaiting: () => void = () => undefined;
let patience: ReturnType<typeof setTimeout> | undefined;

function startLeaving(): void {
  leaving = true;
  nextPage ??= new Promise((resolve) => {
    stopWaiting = resolve;
  });
  clearTimeout(patience);
  patience = setTimeout(stay, STILL_HERE_AFTER_MS);
}

function stay(): void {
  leaving = false;
  errorWaits = false;
  nextPage = null;
  clearTimeout(patience);
  stopWaiting();
}

function carryOn(): void {
  if (errorWaits) leaving = false;
  else stay();
}

function comeBack(event: PageTransitionEvent): void {
  if (!event.persisted) return;
  if (outdated || errorWaits) reloadPage();
  else stay();
}

export function watchLeavingPage(): () => void {
  const watch = new AbortController();
  const { signal } = watch;

  window.addEventListener("beforeunload", startLeaving, { signal });
  window.addEventListener("pagehide", startLeaving, { signal });
  window.addEventListener("pageshow", comeBack, { signal });
  window.addEventListener("pointerdown", carryOn, { capture: true, signal });
  window.addEventListener("keydown", carryOn, { capture: true, signal });

  return () => watch.abort();
}

export function isLeavingPage(): boolean {
  return leaving;
}

export function leavePage(href: string | URL, { replace = false }: { replace?: boolean } = {}): void {
  startLeaving();
  outdated = true;
  if (replace) window.location.replace(href);
  else window.location.assign(href);
}

export function reloadPage(): void {
  startLeaving();
  window.location.reload();
}

export function useNextPage(): void {
  if (!nextPage) return;
  errorWaits = true;
  use(nextPage);
}
