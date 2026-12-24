"use client";

import type { ReactNode } from "react";

import { useEffect, useRef, useState } from "react";

import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/core/utils/cn";
import { useIsWiderThan } from "@/hooks/use-media-query";

import { ProductWindow } from "./product-window";

type Props = {
  children: ReactNode;
  embed: boolean;
  fallbackMessage: string;
  src: string;
  title: string;
};

const DESKTOP_VIEWPORT = { height: 900, width: 1440 } as const;

const FALLBACK_DELAY_MS = 12_000;

export const BROWSER_FRAME_REVEAL_DELAY_MS = 500;

export function BrowserFrame({ children, embed, fallbackMessage, src, title }: Props) {
  const t = useTranslations();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const revealTimer = useRef(0);
  const live = useIsWiderThan("lg") && embed;
  const [inView, setInView] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !live) return;

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;

      setInView(true);
      observer.disconnect();
    });
    observer.observe(frame);

    return () => {
      observer.disconnect();
      window.clearTimeout(revealTimer.current);
      setInView(false);
      setLoaded(false);
      setTimedOut(false);
    };
  }, [live]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / DESKTOP_VIEWPORT.width));
    observer.observe(frame);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || loaded) return;

    const timeout = window.setTimeout(() => setTimedOut(true), FALLBACK_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [inView, loaded]);

  function reveal() {
    window.clearTimeout(revealTimer.current);
    revealTimer.current = window.setTimeout(() => {
      setLoaded(true);
      setTimedOut(false);
    }, BROWSER_FRAME_REVEAL_DELAY_MS);
  }

  return (
    <div
      data-live-preview
      data-reveal
      className="not-prose relative mx-auto w-full max-w-live-preview max-sm:max-w-[19rem]"
    >
      <ProductWindow phoneShaped>
        <div ref={frameRef} className="relative">
          <div data-browser-frame-poster aria-hidden={loaded || undefined}>
            {children}
          </div>

          {timedOut ? (
            <div
              className="absolute inset-x-4 bottom-4 z-10 flex flex-col gap-3 rounded-xl border border-border-strong bg-background/95 p-4 shadow-lg backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between"
              role="status"
            >
              <p className="max-w-xl text-xs leading-5 text-muted-foreground">{fallbackMessage}</p>

              <a
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-foreground hover:underline"
                href={src}
                rel="noreferrer noopener"
                target="_blank"
              >
                {t("BrowserFrame.open")}

                <ArrowUpRight aria-hidden className="size-3" />
              </a>
            </div>
          ) : null}

          {live && inView ? (
            <iframe
              className={cn(
                "absolute top-0 left-0 origin-top-left border-0 bg-sidebar transition-opacity duration-500 ease-out motion-reduce:transition-none",
                loaded ? "opacity-100" : "pointer-events-none opacity-0",
              )}
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              src={src}
              style={{ ...DESKTOP_VIEWPORT, transform: `scale(${scale})` }}
              title={title}
              onLoad={reveal}
            />
          ) : null}
        </div>
      </ProductWindow>
    </div>
  );
}
