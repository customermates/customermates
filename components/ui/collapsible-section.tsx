"use client";

import type { ReactNode } from "react";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Collapsible as CollapsiblePrimitive } from "radix-ui";

import { cn } from "@/core/utils/cn";

import { FOCUS_EDGE_CLASS } from "./focus-line";
import { SECTION_INSET_CLASS } from "./section-rows";

type Props = {
  title: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
};

export function CollapsibleSection({
  title,
  summary,
  actions,
  defaultOpen = false,
  open: openProp,
  id,
  className,
  children,
  onOpenChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  if (openProp && !uncontrolledOpen) setUncontrolledOpen(true);
  const open = openProp ?? uncontrolledOpen;

  function setOpen(next: boolean) {
    if (openProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  return (
    <CollapsiblePrimitive.Root
      className={cn("rounded-lg border", className)}
      data-slot="collapsible-section"
      data-state={open ? "open" : "closed"}
      open={open}
      onOpenChange={setOpen}
    >
      <div className="flex items-center gap-2" data-slot="collapsible-section-header">
        <CollapsiblePrimitive.Trigger
          className={cn(
            "flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold outline-none hover:bg-accent/50",
            FOCUS_EDGE_CLASS,
          )}
          data-slot="collapsible-section-trigger"
          id={id}
          type="button"
        >
          <ChevronRight
            aria-hidden
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          />

          <span className="min-w-0 flex-1 truncate">{title}</span>

          {summary !== undefined && summary !== null && !open ? (
            <span className="max-w-[50%] shrink-0 truncate text-xs font-normal text-muted-foreground">{summary}</span>
          ) : null}
        </CollapsiblePrimitive.Trigger>

        {open && actions ? (
          <div className="flex shrink-0 items-center gap-1 pe-2" data-slot="collapsible-section-actions">
            {actions}
          </div>
        ) : null}
      </div>

      <CollapsiblePrimitive.Content
        className={cn("flex flex-col gap-3 px-3 pb-3", SECTION_INSET_CLASS)}
        data-slot="collapsible-section-content"
      >
        {children}
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  );
}
