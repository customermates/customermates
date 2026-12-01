"use client";

import type { RefObject } from "react";

import { useLayoutEffect } from "react";

const UNSAVED_CHANGES_BAR_CLEARANCE = "--unsaved-changes-bar-clearance";
const bottomBarClearances = new Map<HTMLElement, number>();

function updateBottomBarClearance() {
  const root = document.documentElement;
  if (bottomBarClearances.size)
    root.style.setProperty(UNSAVED_CHANGES_BAR_CLEARANCE, `${Math.max(...bottomBarClearances.values())}px`);
  else root.style.removeProperty(UNSAVED_CHANGES_BAR_CLEARANCE);
}

/** Keeps toasts above a bar or footer that sits in the lower half of the viewport while it is visible. */
export function useBottomBarClearance(ref: RefObject<HTMLElement | null>, visible = true) {
  useLayoutEffect(() => {
    if (!visible) return;
    const bar = ref.current;
    if (!bar) return;
    const update = () => {
      const { top, bottom } = bar.getBoundingClientRect();
      const clearance = top < window.innerHeight && bottom > window.innerHeight / 2 ? window.innerHeight - top : 0;
      bottomBarClearances.set(bar, Math.max(0, Math.ceil(clearance)));
      updateBottomBarClearance();
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(bar);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      bottomBarClearances.delete(bar);
      updateBottomBarClearance();
    };
  }, [ref, visible]);
}
