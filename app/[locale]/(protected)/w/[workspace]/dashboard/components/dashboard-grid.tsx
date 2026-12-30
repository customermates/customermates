"use client";

import type { ComponentProps } from "react";
import type { Breakpoint } from "@/core/types/breakpoint";

import { useLayoutEffect, useRef, useState } from "react";
import { getBreakpointFromWidth } from "react-grid-layout/core";
import { Responsive } from "react-grid-layout/legacy";

import { GRID_BREAKPOINTS, GRID_COLS } from "./grid.constants";

type Props = Omit<
  ComponentProps<typeof Responsive<Breakpoint>>,
  "breakpoints" | "cols" | "onBreakpointChange" | "width"
> & {
  onBreakpointChange: (breakpoint: Breakpoint) => void;
};

export function DashboardGrid({ onBreakpointChange, ...props }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!host.current) return;
    const measured = host.current.getBoundingClientRect().width;
    setWidth(measured);
    onBreakpointChange(getBreakpointFromWidth(GRID_BREAKPOINTS, measured));
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [onBreakpointChange]);

  return (
    <div ref={host}>
      {width !== null && (
        <Responsive
          {...props}
          breakpoints={GRID_BREAKPOINTS}
          cols={GRID_COLS}
          width={width}
          onBreakpointChange={onBreakpointChange}
        />
      )}
    </div>
  );
}
