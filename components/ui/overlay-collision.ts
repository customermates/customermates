"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

import { OVERLAY_COLLISION_PADDING } from "./overlay-contract";

type CollisionPadding = number | Partial<Record<"top" | "right" | "bottom" | "left", number>>;

const listeners = new Set<() => void>();
let clearance = 0;

function setClearance(next: number) {
  if (next === clearance) return;
  clearance = next;
  listeners.forEach((listener) => listener());
}

function measureAssistantClearance() {
  const styles = getComputedStyle(document.documentElement);
  const rems = Number.parseFloat(styles.getPropertyValue("--assistant-clearance")) || 0;
  setClearance(rems * (Number.parseFloat(styles.fontSize) || 16));
}

export function trackAssistantClearance() {
  measureAssistantClearance();
  window.addEventListener("resize", measureAssistantClearance);
  return () => {
    window.removeEventListener("resize", measureAssistantClearance);
    setClearance(0);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const readClearance = () => clearance;
const noClearance = () => 0;

export const InsideAssistantContext = createContext(false);

export function useOverlayCollisionPadding(own?: CollisionPadding): CollisionPadding {
  const beside = useSyncExternalStore(subscribe, readClearance, noClearance);
  const insideAssistant = useContext(InsideAssistantContext);
  if (own !== undefined) return own;
  if (!beside || insideAssistant) return OVERLAY_COLLISION_PADDING;

  return {
    top: OVERLAY_COLLISION_PADDING,
    right: OVERLAY_COLLISION_PADDING + beside,
    bottom: OVERLAY_COLLISION_PADDING,
    left: OVERLAY_COLLISION_PADDING,
  };
}
