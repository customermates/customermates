"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

import { findAnchorElement } from "@/components/shared/top-bar-anchor";
import { findAgentUiTarget } from "@/ee/agent-chat/ui-targets";
import { FOCUS_PARAM, focusKey, parseFocus, type FocusKind, type FocusTarget } from "./focus-href";

const HIGHLIGHT_MS = 2400;
const WAIT_MS = 6000;
const LOOK_AGAIN_MS = 120;
const highlightTimers = new WeakMap<HTMLElement, number>();

function clearFocusParam() {
  const url = new URL(window.location.href);
  url.searchParams.delete(FOCUS_PARAM);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function highlightFocusTarget(target: FocusTarget) {
  const selector = `[data-focus-target="${CSS.escape(focusKey(target))}"]`;
  const page = window.location.pathname;
  const started = Date.now();
  const attempt = () => {
    if (window.location.pathname !== page || Date.now() - started > WAIT_MS) return;
    const element =
      target.kind === "control"
        ? findAnchorElement(findAgentUiTarget(target.id)?.elementId ?? target.id)
        : document.querySelector<HTMLElement>(selector);
    if (!element) {
      window.setTimeout(attempt, LOOK_AGAIN_MS);
      return;
    }
    const follow = () => {
      if (!element.isConnected) attempt();
      else if (element.hasAttribute("data-focus-highlight")) window.setTimeout(follow, LOOK_AGAIN_MS);
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block: "center", inline: "center", behavior: reduced ? "auto" : "smooth" });
    element.setAttribute("data-focus-highlight", "");
    window.clearTimeout(highlightTimers.get(element));
    highlightTimers.set(
      element,
      window.setTimeout(() => element.removeAttribute("data-focus-highlight"), HIGHLIGHT_MS),
    );
    window.setTimeout(follow, LOOK_AGAIN_MS);
  };
  attempt();
}

export function useFocusTarget(kinds: readonly FocusKind[], open: (target: FocusTarget) => boolean, ready = true) {
  const value = useSearchParams()?.get(FOCUS_PARAM) ?? null;
  const handled = useRef<string | null>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (!value) handled.current = null;
    const target = parseFocus(value);
    if (!ready || !target || !kinds.includes(target.kind) || handled.current === value) return;
    if (!openRef.current(target)) return;
    handled.current = value;
    clearFocusParam();
    highlightFocusTarget(target);
  }, [kinds, ready, value]);
}
