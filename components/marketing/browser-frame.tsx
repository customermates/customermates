"use client";

import type { ReactNode } from "react";

import { useEffect, useRef, useState } from "react";

import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { useIsWiderThan } from "@/hooks/use-media-query";

import { LiveDemoFrame } from "./live-demo-frame";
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

export function BrowserFrame({ children, embed, fallbackMessage, src, title }: Props) {
  const t = useTranslations();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const live = useIsWiderThan("lg") && embed;
  const [inView, setInView] = useState(false);
  const [ready, setReady] = useState(false);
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
      setInView(false);
      setReady(false);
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
    if (!inView || ready) return;

    const timeout = window.setTimeout(() => setTimedOut(true), FALLBACK_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [inView, ready]);

  function reveal() {
    setReady(true);
    setTimedOut(false);
  }

  return (
    <div
      data-live-preview
      data-reveal
      className="not-prose relative mx-auto w-full max-w-live-preview max-sm:max-w-[19rem]"
    >
      <ProductWindow phoneShaped>
        <div ref={frameRef} className="relative">
          <div data-browser-frame-poster aria-hidden={ready || undefined}>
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
                rel="nofollow noopener noreferrer"
                target="_blank"
              >
                {t("BrowserFrame.open")}

                <ArrowUpRight aria-hidden className="size-3" />
              </a>
            </div>
          ) : null}

          {live && inView ? (
            <LiveDemoFrame
              ready={ready}
              shown={ready}
              src={src}
              style={{ ...DESKTOP_VIEWPORT, transform: `scale(${scale})` }}
              title={title}
              onReady={reveal}
            />
          ) : null}
        </div>
      </ProductWindow>
    </div>
  );
}
