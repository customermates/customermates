"use client";

import { type RefObject, useEffect, useState } from "react";

import { CONSENT_KEEP_CLEAR_SELECTOR } from "./consent-keep-clear";

const PHONE_MEDIA = "(width < 40rem)";

function keepClearElements(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(CONSENT_KEEP_CLEAR_SELECTOR)];
}

function overlapsBar(elements: HTMLElement[], barTop: number, barBottom: number): boolean {
  return elements.some((element) => {
    const area = element.getBoundingClientRect();
    return area.height > 0 && area.bottom > barTop && area.top < barBottom;
  });
}

function scrollerOf(element: HTMLElement | null): HTMLElement {
  for (let node = element?.parentElement; node; node = node.parentElement)
    if (/(auto|scroll)/u.test(getComputedStyle(node).overflowY)) return node;
  return document.body;
}

export function useConsentBarKeepClear(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  pathname: string,
): boolean {
  const [covering, setCovering] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (typeof window.matchMedia !== "function" || typeof ResizeObserver === "undefined") {
      setCovering(false);
      return;
    }

    const phone = window.matchMedia(PHONE_MEDIA);
    let padded: HTMLElement | null = null;
    const clearRoom = () => {
      padded?.style.removeProperty("padding-bottom");
      padded = null;
    };
    let frame = 0;
    const measure = () => {
      frame = 0;
      const anchorElement = anchor.current;
      const barElement = bar.current;
      if (!phone.matches || !anchorElement || !barElement) {
        clearRoom();
        setCovering(false);
        return;
      }
      const elements = keepClearElements();
      const barBottom = anchorElement.getBoundingClientRect().top;
      const barTop = barBottom - barElement.offsetHeight;
      const scroller = scrollerOf(elements[0] ?? document.querySelector("main"));
      if (scroller !== padded) clearRoom();
      scroller.style.paddingBottom = `${Math.ceil(window.innerHeight - barTop)}px`;
      padded = scroller;
      setCovering(overlapsBar(elements, barTop, barBottom));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };

    const resize = new ResizeObserver(schedule);
    if (bar.current) resize.observe(bar.current);
    resize.observe(document.body);
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    phone.addEventListener("change", schedule);
    schedule();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      phone.removeEventListener("change", schedule);
      clearRoom();
    };
  }, [open, anchor, bar, pathname]);

  return covering;
}
