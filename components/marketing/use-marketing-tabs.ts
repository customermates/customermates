"use client";

import type { KeyboardEvent } from "react";

import { useId, useRef } from "react";

export function marketingTabTarget(key: string, index: number, count: number): number | null {
  if (count < 1) return null;
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function useMarketingTabs(count: number, select: (index: number) => void) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  return {
    baseId,
    tabRefs,
    tabId: (index: number) => `${baseId}-tab-${index}`,
    panelId: (index: number) => `${baseId}-panel-${index}`,
    tabRef: (index: number) => (element: HTMLButtonElement | null) => {
      tabRefs.current[index] = element;
    },
    onTabKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      const next = marketingTabTarget(event.key, index, count);
      if (next === null) return;
      event.preventDefault();
      select(next);
      tabRefs.current[next]?.focus();
    },
  };
}
