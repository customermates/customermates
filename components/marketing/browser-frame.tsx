"use client";

import type { ReactNode } from "react";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useIsWiderThan } from "@/hooks/use-media-query";

import { LiveDemoFrame } from "./live-demo-frame";
import { LiveDemoOffer } from "./live-demo-offer";
import { ProductWindow } from "./product-window";

type Props = {
  children: ReactNode;
  embed: boolean;
  src: string;
  title: string;
};

const DESKTOP_VIEWPORT = { height: 900, width: 1440 } as const;

export function BrowserFrame({ children, embed, src, title }: Props) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const live = useIsWiderThan("lg") && embed;
  const [inView, setInView] = useState(false);
  const [ready, setReady] = useState(false);
  const [silent, setSilent] = useState(false);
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
      setSilent(false);
    };
  }, [live]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / DESKTOP_VIEWPORT.width));
    observer.observe(frame);

    return () => observer.disconnect();
  }, []);

  function showDemo(demo: HTMLIFrameElement) {
    const isReached = frameRef.current?.contains(document.activeElement);
    flushSync(() => setReady(true));
    if (isReached) demo.focus({ preventScroll: true });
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

          {silent && !ready ? <LiveDemoOffer href={src} /> : null}

          {live && inView ? (
            <LiveDemoFrame
              ready={ready}
              shown={ready}
              src={src}
              style={{ ...DESKTOP_VIEWPORT, transform: `scale(${scale})` }}
              title={title}
              onReady={showDemo}
              onSilent={() => setSilent(true)}
            />
          ) : null}
        </div>
      </ProductWindow>
    </div>
  );
}
