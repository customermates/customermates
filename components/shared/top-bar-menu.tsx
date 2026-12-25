"use client";

import type { ReactNode } from "react";

import type { AppModalActionProps } from "@/components/modal/app-modal-action";

import { createContext, useContext } from "react";
import { LoaderCircle } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAfterOverlayClose } from "@/components/ui/use-after-overlay-close";
import { SPIN_CLASS } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { IntlLink } from "@/i18n/navigation";

export type TopBarMenuAction = AppModalActionProps & { count?: number; marked?: boolean };

const AfterTopBarMenuContext = createContext<(run: () => void) => void>((run) => run());

export function useAfterTopBarMenu() {
  return useContext(AfterTopBarMenuContext);
}

export function TopBarMark({ className }: { className: string }) {
  return <span aria-hidden="true" className={cn(className, "size-2 rounded-full bg-primary")} data-top-bar-mark="" />;
}

export function TopBarCount({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-warning/25 px-1.5 text-micro font-medium text-warning-soft-foreground tabular-nums",
        className,
      )}
    >
      {count}
    </span>
  );
}

export function isMarkedTopBarAction(action: TopBarMenuAction) {
  return action.marked === true || action.pressed === true;
}

function TopBarMenuRow({ action }: { action: TopBarMenuAction }) {
  const afterClose = useAfterTopBarMenu();
  const Icon = action.busy ? LoaderCircle : action.icon;
  const variant = action.variant === "destructive" ? "destructive" : "default";
  const content = (
    <>
      <Icon aria-hidden className={cn("size-4", action.busy && SPIN_CLASS)} />

      {action.label}

      {action.count ? <TopBarCount className="ml-auto" count={action.count} /> : null}

      {isMarkedTopBarAction(action) && <TopBarMark className="ml-auto" />}
    </>
  );

  if (action.href) {
    return (
      <DropdownMenuItem asChild variant={variant}>
        {action.external ? (
          <a href={action.href} id={action.anchorId} rel="noreferrer" target="_blank">
            {content}
          </a>
        ) : (
          <IntlLink
            data-navigation-guard-handled={action.onNavigate ? "" : undefined}
            href={action.href}
            id={action.anchorId}
            onClick={action.onNavigate}
          >
            {content}
          </IntlLink>
        )}
      </DropdownMenuItem>
    );
  }

  return (
    <DropdownMenuItem
      {...(action.pressed === undefined ? {} : { "aria-checked": action.pressed, role: "menuitemcheckbox" })}
      disabled={action.disabled || action.busy}
      id={action.anchorId}
      variant={variant}
      onSelect={() => {
        const { onClick } = action;
        if (onClick) afterClose(() => runUserAction(onClick));
      }}
    >
      {content}
    </DropdownMenuItem>
  );
}

export function TopBarMenuRows({ actions }: { actions: readonly TopBarMenuAction[] }) {
  return actions.map((action) => <TopBarMenuRow key={action.id} action={action} />);
}

export function TopBarMenu({
  button,
  tooltip,
  labelledBy,
  className,
  children,
}: {
  button: ReactNode;
  tooltip?: string;
  labelledBy?: string;
  className?: string;
  children: ReactNode;
}) {
  const { defer, onCloseAutoFocus } = useAfterOverlayClose();
  const trigger = <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>;

  return (
    <DropdownMenu>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>

          <TooltipContent>{tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}

      <DropdownMenuContent
        align="end"
        aria-labelledby={labelledBy}
        className={className}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <AfterTopBarMenuContext.Provider value={(run) => defer(run, { keepFocus: false })}>
          {children}
        </AfterTopBarMenuContext.Provider>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
