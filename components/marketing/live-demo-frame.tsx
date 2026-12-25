"use client";

import type { ComponentProps } from "react";

import { useEffect, useRef, useState } from "react";

import { DEMO_READY_MESSAGE } from "@/core/marketing/demo-ready-message";
import { cn } from "@/core/utils/cn";

export const LIVE_DEMO_PATIENCE_MS = 4_000;

type Props = Omit<ComponentProps<"iframe">, "inert" | "onLoad" | "ref" | "referrerPolicy" | "sandbox"> & {
  ready: boolean;
  shown: boolean;
  title: string;
  onReady: (frame: HTMLIFrameElement) => void;
};

export function LiveDemoFrame({ className, ready, shown, title, onReady, ...props }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || ready) return;

    function listen({ data, source }: MessageEvent) {
      if (frame && data === DEMO_READY_MESSAGE && source === frame.contentWindow) readyRef.current(frame);
    }

    window.addEventListener("message", listen);

    return () => window.removeEventListener("message", listen);
  }, [ready]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || ready || loads === 0) return;

    let patience = 0;
    const observer = new IntersectionObserver((entries) => {
      window.clearTimeout(patience);
      if (entries.at(-1)?.isIntersecting)
        patience = window.setTimeout(() => readyRef.current(frame), LIVE_DEMO_PATIENCE_MS);
    });
    observer.observe(frame);

    return () => {
      observer.disconnect();
      window.clearTimeout(patience);
    };
  }, [loads, ready]);

  return (
    <iframe
      ref={frameRef}
      className={cn(
        "absolute top-0 left-0 origin-top-left border-0 bg-sidebar transition-opacity duration-500 ease-out motion-reduce:transition-none",
        shown ? "opacity-100" : "pointer-events-none opacity-0",
        className,
      )}
      inert={!shown}
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
      title={title}
      onLoad={() => setLoads((count) => count + 1)}
      {...props}
    />
  );
}
