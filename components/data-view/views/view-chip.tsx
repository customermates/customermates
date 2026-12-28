"use client";

import type { KeyboardEventHandler, MouseEventHandler, ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { ItemActions } from "@/components/ui/item-actions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/core/utils/cn";

const VIEW_SURFACE_CLASS =
  "border border-border bg-secondary text-muted-foreground shadow-xs hover:bg-secondary-hover hover:text-foreground";

export const VIEW_TAB_CLASS = cn(
  buttonVariants({ variant: "ghost", size: "sm" }),
  "h-7 max-w-36 flex-none rounded-full px-2.5 text-xs font-medium sm:max-w-56",
  VIEW_SURFACE_CLASS,
);

const VIEW_TAB_ACTIVE_CLASS =
  "border-primary/25 bg-primary/10 text-primary-soft-foreground hover:bg-primary/10 hover:text-primary-soft-foreground";

const VIEW_MODIFIED_DOT_CLASS = "absolute -right-0.5 -top-0.5 size-2 rounded-full bg-primary";

type Props = {
  className?: string;
  href: string;
  id?: string;
  isActive: boolean;
  isModified?: boolean;
  label: string;
  icon?: ReactNode;
  shared?: "mine" | "others";
  modifiedLabel?: string;
  preview: ReactNode;
  tabIndex: 0 | -1;
  onKeyDown?: KeyboardEventHandler<HTMLAnchorElement>;
  onSelect?: MouseEventHandler<HTMLAnchorElement>;
  focusKey?: string;
  menu?: ReactNode;
  onMenuCloseAutoFocus?: (event: Event) => void;
};

export function ViewChip({
  className,
  href,
  id,
  isActive,
  isModified = false,
  label,
  icon,
  shared,
  modifiedLabel,
  preview,
  tabIndex,
  onKeyDown,
  onSelect,
  focusKey,
  menu,
  onMenuCloseAutoFocus,
}: Props) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <ItemActions href={menu ? href : undefined} menu={menu} onCloseAutoFocus={onMenuCloseAutoFocus}>
          <a
            aria-current={isActive ? "page" : undefined}
            className={cn(VIEW_TAB_CLASS, "relative", isActive && VIEW_TAB_ACTIVE_CLASS, className)}
            data-focus-target={focusKey}
            data-view-chip=""
            data-view-modified={isModified ? "" : undefined}
            data-view-shared={shared}
            href={href}
            id={id}
            tabIndex={tabIndex}
            onClick={onSelect}
            onKeyDown={onKeyDown}
          >
            {icon}

            <span className="truncate">{label}</span>

            {isModified && (
              <>
                <span aria-hidden="true" className={VIEW_MODIFIED_DOT_CLASS} />

                <span className="sr-only">{modifiedLabel}</span>
              </>
            )}
          </a>
        </ItemActions>
      </TooltipTrigger>

      <TooltipContent className="max-w-xs">{preview}</TooltipContent>
    </Tooltip>
  );
}
