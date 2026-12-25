"use client";

import * as React from "react";
import { Command as CommandPrimitive, defaultFilter as commandScore, useCommandState } from "cmdk";
import { SearchIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/core/utils/cn";
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useOverlayFocusReturn } from "@/components/ui/use-overlay-focus-return";

const CommandDialogCloseContext = React.createContext(false);

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandDialogCloseContext.Provider value={false}>
      <CommandPrimitive
        className={cn(
          "flex size-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
          className,
        )}
        data-slot="command"
        {...props}
      />
    </CommandDialogCloseContext.Provider>
  );
}

function CommandDialog({
  title,
  description,
  children,
  className,
  commandProps,
  showCloseButton = true,
  focusReturnTarget,
  focusReturnFallback,
  open,
  onEscapeKeyDown,
  ...props
}: React.ComponentProps<typeof Dialog> & {
  title: string;
  description: string;
  className?: string;
  commandProps?: React.ComponentProps<typeof Command>;
  showCloseButton?: boolean;
  focusReturnTarget?: HTMLElement | null;
  focusReturnFallback?: HTMLElement | null;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}) {
  const focusReturn = useOverlayFocusReturn(open, focusReturnTarget, focusReturnFallback);

  return (
    <Dialog open={open} {...props}>
      <DialogContent
        className={cn("overflow-hidden p-0", className)}
        showCloseButton={false}
        onEscapeKeyDown={onEscapeKeyDown}
        {...focusReturn}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>

          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <Command
          {...commandProps}
          className={cn(
            "**:data-[slot=command-input-wrapper]:h-11 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 **:[[cmdk-input]]:h-11 **:[[cmdk-item]]:min-h-10 md:**:[[cmdk-item]]:min-h-8 md:**:[[cmdk-item]]:py-1",
            commandProps?.className,
          )}
        >
          <CommandDialogCloseContext.Provider value={showCloseButton}>{children}</CommandDialogCloseContext.Provider>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function useCommandInputAria(containerRef: React.RefObject<HTMLElement | null>, expanded?: boolean) {
  const selectedValue = useCommandState((state) => state.value);
  const listIdRef = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    const input = containerRef.current?.querySelector<HTMLInputElement>("[cmdk-input]");
    if (!input) return;

    const label = document.getElementById(input.getAttribute("aria-labelledby") ?? "");
    if (label && !label.textContent) input.removeAttribute("aria-labelledby");

    listIdRef.current ??= input.getAttribute("aria-controls");
    const listId = listIdRef.current;
    if (expanded !== undefined) {
      input.setAttribute("aria-expanded", String(expanded));
      if (expanded && listId) input.setAttribute("aria-controls", listId);
      else input.removeAttribute("aria-controls");
    }

    const list = expanded !== false && listId ? document.getElementById(listId) : null;
    const option = selectedValue ? list?.querySelector<HTMLElement>('[cmdk-item][aria-selected="true"]') : null;
    if (option?.id) input.setAttribute("aria-activedescendant", option.id);
    else input.removeAttribute("aria-activedescendant");
  });
}

function CommandInput({
  className,
  pendingLabel,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input> & { pendingLabel?: string }) {
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const showCloseButton = React.useContext(CommandDialogCloseContext);
  useCommandInputAria(wrapperRef);

  return (
    <div ref={wrapperRef} className="flex h-9 items-center gap-2 border-b px-3" data-slot="command-input-wrapper">
      {pendingLabel ? (
        <Spinner aria-label={pendingLabel} className="shrink-0 opacity-50" size="sm" />
      ) : (
        <SearchIcon className="size-4 shrink-0 opacity-50" />
      )}

      <CommandPrimitive.Input
        aria-label={props.placeholder}
        className={cn(
          "flex h-10 w-full rounded-md bg-transparent py-3 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        data-slot="command-input"
        {...props}
      />

      {showCloseButton && (
        <DialogCloseButton
          inline
          className="-mr-2 shrink-0"
          onKeyDown={(event) => {
            if (event.key === "Enter") event.stopPropagation();
          }}
        />
      )}
    </div>
  );
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  const t = useTranslations();
  return (
    <CommandPrimitive.List
      className={cn(
        "max-h-[min(300px,var(--overlay-block-budget))] scroll-py-1 overflow-x-hidden overflow-y-auto overscroll-contain",
        className,
      )}
      data-slot="command-list"
      label={t("Common.ariaLabels.suggestions")}
      {...props}
    />
  );
}

function CommandEmpty({
  persistent = false,
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty> & { persistent?: boolean }) {
  if (persistent) {
    return (
      <div className={cn("py-6 text-center text-sm", className)} data-slot="command-empty" role="status" {...props} />
    );
  }
  return (
    <CommandPrimitive.Empty
      className={cn("py-6 text-center text-sm", className)}
      data-slot="command-empty"
      {...props}
    />
  );
}

function CommandGroup({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      className={cn(
        "overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground",
        className,
      )}
      data-slot="command-group"
      {...props}
    />
  );
}

function CommandItem({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-selected data-[selected=true]:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        "forced-colors:data-[selected=true]:outline-1 forced-colors:data-[selected=true]:-outline-offset-1",
        className,
      )}
      data-slot="command-item"
      {...props}
    />
  );
}

export {
  Command,
  CommandPrimitive,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  useCommandInputAria,
  commandScore,
};
