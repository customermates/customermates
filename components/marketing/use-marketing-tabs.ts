"use client";

import type { KeyboardEvent } from "react";

import { useId, useRef } from "react";

type TabVisibility = (index: number) => boolean;

const everyTab: TabVisibility = () => true;

// Arrow keys, Home and End move among the visible tabs only; a tab hidden at the current breakpoint is skipped.
export function marketingTabTarget(
  key: string,
  index: number,
  count: number,
  isVisible: TabVisibility = everyTab,
): number | null {
  const step = key === "ArrowRight" || key === "Home" ? 1 : key === "ArrowLeft" || key === "End" ? -1 : 0;
  if (step === 0) return null;

  const start = key === "Home" ? -1 : key === "End" ? count : index;
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = (((start + step * offset) % count) + count) % count;
    if (isVisible(candidate)) return candidate;
  }

  return null;
}

export function useMarketingTabs(count: number, select: (index: number) => void, isVisible?: TabVisibility) {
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
      const next = marketingTabTarget(event.key, index, count, isVisible);
      if (next === null) return;
      event.preventDefault();
      select(next);
      tabRefs.current[next]?.focus();
    },
  };
}
