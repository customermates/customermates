"use client";

import type { ReactNode } from "react";

import { createContext, useContext, useEffect, useRef } from "react";
import { Tabs as TabsPrimitive } from "radix-ui";

import { cn } from "@/core/utils/cn";
import { useIsWiderThan } from "@/hooks/use-media-query";
import { FOCUS_EDGE_CLASS } from "./focus-line";

type SegmentedControlItem<Value extends string> = {
  value: Value;
  label: ReactNode;
  disabled?: boolean;
  id?: string;
  controls?: string | false;
} & ({ invalid?: false; invalidLabel?: undefined } | { invalid?: boolean; invalidLabel: string });

type Props<Value extends string> = {
  value: Value;
  items: readonly SegmentedControlItem<Value>[];
  label: string;
  describedBy?: string;
  idPrefix?: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
  listClassName?: string;
  children?: ReactNode;
  onValueChange: (value: Value) => void;
};

export function SegmentedControl<Value extends string>({ orientation = "horizontal", ...props }: Props<Value>) {
  return orientation === "vertical" ? <SidebarSegments {...props} /> : <Segments {...props} sidebar={false} />;
}

function SidebarSegments<Value extends string>(props: Omit<Props<Value>, "orientation">) {
  const isWide = useIsWiderThan("md");
  return <Segments {...props} sidebar={isWide} />;
}

function Segments<Value extends string>({
  value,
  items,
  label,
  describedBy,
  idPrefix,
  className,
  listClassName,
  children,
  sidebar,
  onValueChange,
}: Omit<Props<Value>, "orientation"> & { sidebar: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current;
    const chosen = row?.querySelector<HTMLElement>('[data-state="active"]');
    if (!row || !chosen) return;
    const end = chosen.offsetLeft + chosen.offsetWidth;
    if (chosen.offsetLeft < row.scrollLeft) row.scrollLeft = chosen.offsetLeft;
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
  }, [value]);
  return (
    <SegmentIdPrefixContext.Provider value={idPrefix}>
      <TabsPrimitive.Root
        activationMode="automatic"
        className={cn(
          "flex min-h-0 flex-col gap-3",
          sidebar && "grid grid-cols-[10rem_minmax(0,1fr)] items-start gap-6",
          className,
        )}
        data-orientation={sidebar ? "vertical" : "horizontal"}
        data-slot="segmented-control"
        orientation={sidebar ? "vertical" : "horizontal"}
        value={value}
        onValueChange={(next) => onValueChange(next as Value)}
      >
        <TabsPrimitive.List
          ref={list}
          aria-describedby={describedBy}
          aria-label={label}
          className={cn(
            sidebar
              ? "flex w-full shrink-0 flex-col gap-0.5 text-muted-foreground"
              : "relative grid h-8 w-full shrink-0 auto-cols-[minmax(max-content,1fr)] grid-flow-col gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-lg border border-border bg-muted p-0.5 text-muted-foreground",
            listClassName,
          )}
          data-slot="segmented-control-list"
        >
          {items.map((item) => (
            <TabsPrimitive.Trigger
              key={item.value}
              className={cn(
                "inline-flex min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium whitespace-nowrap transition-colors outline-none",
                "hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
                FOCUS_EDGE_CLASS,
                sidebar
                  ? "h-8 justify-start px-2.5 data-[state=active]:bg-accent data-[state=active]:text-foreground"
                  : "data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm dark:data-[state=active]:bg-accent",
              )}
              data-invalid={item.invalid || undefined}
              data-slot="segmented-control-item"
              disabled={item.disabled}
              {...(item.controls === undefined ? {} : { "aria-controls": item.controls || undefined })}
              {...(item.id ? { id: item.id } : idPrefix ? { id: segmentId(idPrefix, item.value) } : {})}
              value={item.value}
            >
              <span className="truncate">{item.label}</span>

              {item.invalid && (
                <>
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" data-tab-error-dot="" />

                  {item.invalidLabel ? <span className="sr-only">{item.invalidLabel}</span> : null}
                </>
              )}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>

        {children}
      </TabsPrimitive.Root>
    </SegmentIdPrefixContext.Provider>
  );
}

const SegmentIdPrefixContext = createContext<string | undefined>(undefined);

function segmentId(idPrefix: string, value: string) {
  return `${idPrefix}-tab-${value}`;
}

export function SegmentedControlPanel({
  value,
  forceMount,
  className,
  children,
}: {
  value: string;
  forceMount?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const idPrefix = useContext(SegmentIdPrefixContext);
  return (
    <TabsPrimitive.Content
      {...(idPrefix ? { "aria-labelledby": segmentId(idPrefix, value) } : {})}
      className={cn(
        "min-h-0 flex-1 outline-none",
        FOCUS_EDGE_CLASS,
        forceMount && "data-[state=inactive]:hidden",
        className,
      )}
      data-slot="segmented-control-panel"
      forceMount={forceMount || undefined}
      value={value}
    >
      {children}
    </TabsPrimitive.Content>
  );
}
