"use client";

import type { CSSProperties, FocusEvent, ReactNode } from "react";

import { useEffect, useRef, useState } from "react";

import { FOCUS_FRAME_CLASS, FOCUS_IN_FRAME_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

type Props = {
  className?: string;
  children: ReactNode;
};

export function MarketingTableFrame({ className, children }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const measure = () => {
      setOverflowing(el.scrollWidth > el.clientWidth + 1);
      setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    el.addEventListener("scroll", measure, { passive: true });

    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, []);

  function revealFocused({ currentTarget, target }: FocusEvent<HTMLDivElement>) {
    if (target === currentTarget || !target.matches(":focus-visible")) return;

    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div
      className={cn(
        "relative overflow-clip rounded-xl border border-border bg-card print:w-fit print:min-w-full",
        FOCUS_FRAME_CLASS,
        className,
      )}
    >
      <div
        ref={scrollRef}
        className={cn(
          "relative [&_:focus-visible]:scroll-mx-10 [&_tbody_:focus-visible]:scroll-mt-[calc(max(var(--table-sticky-top,0px),0px)+5rem)]",
          FOCUS_IN_FRAME_CLASS,
          overflowing ? "overflow-x-auto" : "overflow-x-clip",
        )}
        style={overflowing ? ({ "--table-sticky-top": "0px" } as CSSProperties) : undefined}
        onFocus={revealFocused}
      >
        {children}
      </div>

      {overflowing && !atEnd ? (
        <div
          aria-hidden
          data-table-scroll-hint
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-10 bg-gradient-to-l from-card to-transparent print:hidden"
        />
      ) : null}
    </div>
  );
}
