"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { useId } from "react";
import { LoaderCircle, MoreHorizontal, Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { orderAppModalActions, type AppModalActionProps } from "@/components/modal/app-modal-action";
import { menuAnchors } from "@/components/shared/top-bar-anchor";
import { TOP_BAR_LABEL_CLASS } from "@/components/shared/top-bar-label";
import {
  TopBarCount,
  TopBarMark,
  TopBarMenu,
  TopBarMenuRows,
  isMarkedTopBarAction,
  type TopBarMenuAction,
} from "@/components/shared/top-bar-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SPIN_CLASS } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { IntlLink } from "@/i18n/navigation";

type TopBarIndicatorButtonProps = Omit<ComponentProps<typeof Button>, "children" | "size" | "variant"> & {
  icon: LucideIcon;
  label: string;
  compact?: boolean;
  active: boolean;
};

export function TopBarIndicatorButton({
  icon: Icon,
  label,
  compact = false,
  active,
  ...props
}: TopBarIndicatorButtonProps) {
  return (
    <Button
      aria-label={label}
      className={compact ? "relative text-muted-foreground" : "relative h-8"}
      size={compact ? "icon-sm" : "sm"}
      variant={compact ? "ghost" : "secondary"}
      {...props}
    >
      <Icon className="size-3.5" />

      {active && <TopBarMark className={compact ? "absolute right-1.5 top-1.5" : "absolute -right-0.5 -top-0.5"} />}
    </Button>
  );
}

export function TopBarActionButton({ action }: { action: AppModalActionProps }) {
  const { label, tooltip } = action;
  const busy = action.busy === true;
  const Icon = busy ? LoaderCircle : action.icon;
  const variant = action.variant === "destructive" ? "destructiveOutline" : "secondary";
  const content = <Icon aria-hidden className={cn("size-4", busy && SPIN_CLASS)} />;
  const disabled = !action.href && (action.disabled === true || busy);
  const control = action.href ? (
    action.external ? (
      <Button asChild aria-label={label} className="h-8" data-slot="top-bar-action" size="icon-sm" variant={variant}>
        <a href={action.href} id={action.anchorId} rel="noreferrer" target="_blank">
          {content}
        </a>
      </Button>
    ) : (
      <Button asChild aria-label={label} className="h-8" data-slot="top-bar-action" size="icon-sm" variant={variant}>
        <IntlLink
          data-navigation-guard-handled={action.onNavigate ? "" : undefined}
          href={action.href}
          id={action.anchorId}
          onClick={action.onNavigate}
        >
          {content}
        </IntlLink>
      </Button>
    )
  ) : (
    <Button
      aria-hidden={disabled || undefined}
      aria-label={label}
      aria-pressed={action.pressed}
      className="h-8"
      data-slot="top-bar-action"
      disabled={disabled}
      id={action.anchorId}
      size="icon-sm"
      type="button"
      variant={variant}
      onClick={() => {
        if (action.onClick) runUserAction(action.onClick);
      }}
    >
      {content}
    </Button>
  );
  return (
    <Tooltip key={disabled ? "disabled" : "enabled"}>
      <TooltipTrigger asChild>
        {disabled ? (
          <span aria-disabled="true" aria-label={label} className="inline-flex rounded-md" role="button" tabIndex={0}>
            {control}
          </span>
        ) : (
          control
        )}
      </TooltipTrigger>

      <TooltipContent>{tooltip ?? label}</TooltipContent>
    </Tooltip>
  );
}

function TopBarMainButton({ action }: { action: AppModalActionProps }) {
  const { anchorId, icon, label } = action;
  if (action.href !== undefined)
    return <TopBarPrimaryButton anchorId={anchorId} href={action.href} icon={icon} label={label} />;
  const { busy, disabled, onClick } = action;
  return (
    <TopBarPrimaryButton
      anchorId={anchorId}
      disabled={disabled || busy}
      icon={icon}
      label={label}
      onClick={() => runUserAction(onClick)}
    />
  );
}

export function TopBarActionButtons({ actions, main }: { actions: readonly AppModalActionProps[]; main?: string }) {
  const isMobile = useIsMobile();
  const ordered = orderAppModalActions(actions);
  const button = (action: AppModalActionProps) =>
    action.id === main ? (
      <TopBarMainButton key={action.id} action={action} />
    ) : (
      <TopBarActionButton key={action.id} action={action} />
    );
  if (!isMobile || ordered.length <= 2) return ordered.map(button);

  const shown = ordered.find((action) => action.id === main) ?? ordered[0];
  const rows = ordered.filter((action) => action !== shown);
  const more = (
    <TopBarMoreButton key="more" rows={rows}>
      <TopBarMenuRows actions={rows} />
    </TopBarMoreButton>
  );
  return shown === ordered[0] ? [button(shown), more] : [more, button(shown)];
}

export function TopBarPrimaryButton({
  label,
  icon: Icon = Plus,
  leading,
  anchorId,
  count,
  disabled,
  variant = "default",
  ...target
}: {
  label: string;
  icon?: LucideIcon;
  leading?: ReactNode;
  anchorId?: string;
  count?: number;
  disabled?: boolean;
  variant?: "default" | "secondary";
} & ({ onClick: () => void } | { href: string } | { menu: ReactNode; menuClassName?: string })) {
  const content = (
    <>
      {leading ?? <Icon aria-hidden className="size-3.5" />}

      <span className={cn("max-w-64 truncate", TOP_BAR_LABEL_CLASS)}>{label}</span>

      {count ? <TopBarCount count={count} /> : null}
    </>
  );

  if ("href" in target) {
    return (
      <Button asChild aria-label={label} className="h-8" data-slot="top-bar-action" size="sm" variant={variant}>
        <IntlLink href={target.href} id={anchorId}>
          {content}
        </IntlLink>
      </Button>
    );
  }

  const button = (
    <Button
      aria-label={label}
      className="h-8"
      data-slot="top-bar-action"
      disabled={disabled}
      id={anchorId}
      size="sm"
      type="button"
      variant={variant}
      onClick={"onClick" in target ? target.onClick : undefined}
    >
      {content}
    </Button>
  );

  if (!("menu" in target)) return button;

  return (
    <TopBarMenu button={button} className={target.menuClassName} labelledBy={anchorId}>
      {target.menu}
    </TopBarMenu>
  );
}

type TopBarMenuButtonProps = {
  icon: LucideIcon;
  label: string;
  anchorId?: string;
  busy?: boolean;
  disabled?: boolean;
  marked?: boolean;
  menuClassName?: string;
  primary?: boolean;
  children: ReactNode;
  "data-menu-anchors"?: string;
  "data-transfer-menu"?: string;
  "data-thread-folder-move"?: boolean;
};

export function TopBarMenuButton({
  icon: Icon,
  label,
  anchorId,
  busy = false,
  disabled = false,
  marked = false,
  menuClassName,
  primary = false,
  children,
  ...props
}: TopBarMenuButtonProps) {
  const ownId = useId();
  const id = anchorId ?? ownId;
  const ActiveIcon = busy ? LoaderCircle : Icon;

  return (
    <TopBarMenu
      button={
        <Button
          aria-label={label}
          className={marked ? "relative h-8" : "h-8"}
          data-slot="top-bar-action"
          disabled={disabled}
          id={id}
          size={primary ? "sm" : "icon-sm"}
          type="button"
          variant={primary ? "default" : "secondary"}
          {...props}
        >
          <ActiveIcon aria-hidden className={cn(primary && !busy ? "size-3.5" : "size-4", busy && SPIN_CLASS)} />

          {primary && <span className={TOP_BAR_LABEL_CLASS}>{label}</span>}

          {marked && <TopBarMark className="absolute -right-0.5 -top-0.5" />}
        </Button>
      }
      className={menuClassName}
      labelledBy={id}
      tooltip={label}
    >
      {children}
    </TopBarMenu>
  );
}

export function TopBarMoreButton({
  rows,
  busy = false,
  ...props
}: Omit<TopBarMenuButtonProps, "icon" | "label" | "marked"> & { rows: readonly TopBarMenuAction[] }) {
  const t = useTranslations();
  return (
    <TopBarMenuButton
      busy={busy || rows.some((row) => row.busy)}
      data-menu-anchors={menuAnchors(rows)}
      icon={MoreHorizontal}
      label={t("Common.actions.moreActions")}
      marked={rows.some((row) => isMarkedTopBarAction(row) || row.count)}
      {...props}
    />
  );
}
