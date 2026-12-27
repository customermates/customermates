"use client";

import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { AppLink } from "@/components/shared/app-link";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { ItemActions } from "@/components/ui/item-actions";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";

const HEADER_TRIGGER = cn(
  "flex min-w-0 flex-1 items-center gap-2.5 px-3.5 pt-3 pb-2.5 text-left hover:bg-accent/50 disabled:pointer-events-none",
  FOCUS_EDGE_CLASS,
);

const ROW_LAYOUT = "flex h-9 w-full items-center gap-2.5 px-3.5 text-left text-sm";

const NAME_INSET = "ps-10";

const ROW_BUTTON = cn("nodrag hover:bg-accent/50 disabled:pointer-events-none", FOCUS_EDGE_CLASS);

export function ConfigureNode({ dashed = false, className, ...props }: ComponentProps<"div"> & { dashed?: boolean }) {
  return (
    <div
      className={cn(
        "w-88 rounded-xl border border-border text-card-foreground",
        dashed ? "border-dashed bg-card/80" : "bg-card shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

type HeaderTarget =
  | { href: string; onClick?: never; disabled?: never }
  | { onClick: () => void; disabled?: boolean; href?: never }
  | { href?: never; onClick?: never; disabled?: never };

export function ConfigureNodeHeader({
  icon: Icon,
  name,
  kind,
  badge,
  action,
  menu,
  label,
  compact = false,
  ...target
}: HeaderTarget & {
  icon: LucideIcon;
  name: string;
  kind?: string;
  badge?: ReactNode;
  action?: ReactNode;
  menu?: ReactNode;
  label?: string;
  compact?: boolean;
}) {
  const content = (
    <>
      <Icon aria-hidden className="size-4 shrink-0" />

      <span
        className={cn("min-w-0 flex-1 truncate font-semibold", compact ? "text-sm" : "text-base")}
        data-configure-node-name=""
      >
        {name}
      </span>

      {kind && <span className={cn("shrink-0 text-muted-foreground", compact ? "text-xs" : "text-sm")}>{kind}</span>}

      {badge}
    </>
  );
  const rounding = action ? "rounded-tl-xl" : "rounded-t-xl";
  const trigger = target.href ? (
    <AppLink appearance="unstyled" className={cn(HEADER_TRIGGER, rounding)} draggable={false} href={target.href}>
      {content}
    </AppLink>
  ) : target.onClick ? (
    <button
      aria-label={label ?? name}
      className={cn(HEADER_TRIGGER, rounding)}
      disabled={target.disabled}
      type="button"
      onClick={target.onClick}
    >
      {content}
    </button>
  ) : (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-3.5", compact ? "h-10" : "pt-3 pb-2.5")}>
      {content}
    </div>
  );
  if (!action) return trigger;
  return (
    <ItemActions href={target.href} menu={menu}>
      <div className="flex items-center gap-1 rounded-t-xl pe-2">
        {trigger}

        {action}
      </div>
    </ItemActions>
  );
}

export function ConfigureNodeRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="border-t border-border py-1">
      {children}
    </ul>
  );
}

type RowContent = { marker?: ReactNode; name: ReactNode; detail?: ReactNode; kind: ReactNode };

function ConfigureNodeRowContent({ marker, name, detail, kind }: RowContent) {
  return (
    <>
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
        {marker}
      </span>

      <span className="min-w-0 flex-auto truncate">
        <span className="font-medium" data-configure-node-row-name="">
          {name}
        </span>

        {detail && <span className="text-muted-foreground"> {detail}</span>}
      </span>

      <span className={cn("truncate text-muted-foreground", detail ? "shrink-0" : "min-w-0 shrink-[99]")}>{kind}</span>
    </>
  );
}

export function ConfigureNodeRow({
  marker,
  name,
  detail,
  kind,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children"> & RowContent) {
  return (
    <button className={cn(ROW_LAYOUT, ROW_BUTTON, className)} type="button" {...props}>
      <ConfigureNodeRowContent detail={detail} kind={kind} marker={marker} name={name} />
    </button>
  );
}

export function ConfigureNodeMore({
  expanded,
  label,
  onToggle,
  ...props
}: Omit<ComponentProps<"button">, "children" | "onClick"> & {
  expanded: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <li>
      <button
        aria-expanded={expanded}
        className={cn(
          "nodrag flex h-9 w-full items-center px-3.5 text-left text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          NAME_INSET,
          FOCUS_EDGE_CLASS,
        )}
        type="button"
        onClick={onToggle}
        {...props}
      >
        {label}
      </button>
    </li>
  );
}

export function ConfigureNodeFooter({ children }: { children: ReactNode }) {
  return (
    <div className={cn("border-t border-border py-2 pe-3.5 text-sm text-muted-foreground", NAME_INSET)}>{children}</div>
  );
}

export function ConfigureNodeCount({ count, unit }: { count: number; unit: string }) {
  const intlStore = useHydratedIntlStore();
  return (
    <span className="flex items-baseline gap-1">
      <span className="text-base font-semibold text-foreground tabular-nums">{intlStore.formatNumber(count)}</span>

      <span>{unit}</span>
    </span>
  );
}
