"use client";

import { useEffect } from "react";

import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";

const PLACEHOLDER_SELECTOR = '[data-loading-shape], [data-slot="skeleton"]:not([data-skeleton-shape])';

export const DEMO_SETTLED_MS = 300;

export function DemoReadySignal() {
  useEffect(() => {
    if (window.parent === window) return;

    let settled = 0;
    const observer = new MutationObserver(waitUntilSettled);

    function waitUntilSettled() {
      window.clearTimeout(settled);
      if (document.querySelector(PLACEHOLDER_SELECTOR)) return;

      settled = window.setTimeout(() => {
        observer.disconnect();
        window.parent.postMessage(DEMO_READY_MESSAGE, "*");
      }, DEMO_SETTLED_MS);
    }

    observer.observe(document.body, { childList: true, subtree: true });
    waitUntilSettled();

    return () => {
      observer.disconnect();
      window.clearTimeout(settled);
    };
  }, []);

  return null;
}
