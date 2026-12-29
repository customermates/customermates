"use client";

import * as React from "react";
import { CheckIcon, ChevronRightIcon, CircleIcon } from "lucide-react";
import { ContextMenu as ContextMenuPrimitive, DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

import { cn } from "@/core/utils/cn";
import { FOCUS_ENTRY_CLASS } from "./focus-line";
import { useMenuSurface } from "./menu-surface";
import { useOverlayCollisionPadding } from "./overlay-collision";

function useMenuParts() {
  return useMenuSurface() === "context"
    ? (ContextMenuPrimitive as unknown as typeof DropdownMenuPrimitive)
    : DropdownMenuPrimitive;
}

const MenuOpenContext = React.createContext({ open: false, changeOpen: (_open: boolean) => {} });

function DropdownMenu({ ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const [ownOpen, setOwnOpen] = React.useState(props.defaultOpen ?? false);
  const open = props.open ?? ownOpen;
  const changeOpen = (next: boolean) => {
    setOwnOpen(next);
    props.onOpenChange?.(next);
  };
  return (
    <MenuOpenContext.Provider value={{ open, changeOpen }}>
      <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} open={open} onOpenChange={changeOpen} />
    </MenuOpenContext.Provider>
  );
}

function DropdownMenuTrigger({
  onClick,
  onPointerCancel,
  onPointerDown,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  const { open, changeOpen } = React.useContext(MenuOpenContext);
  const openAfterTap = React.useRef<boolean | null>(null);
  return (
    <DropdownMenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      onClick={(event) => {
        onClick?.(event);
        if (openAfterTap.current !== null && !event.defaultPrevented) changeOpen(openAfterTap.current);
        openAfterTap.current = null;
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        openAfterTap.current = null;
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        const tapped = ["touch", "pen"].includes(event.pointerType) && !event.defaultPrevented;
        openAfterTap.current = tapped ? !open : null;
        if (tapped) event.preventDefault();
      }}
      {...props}
    />
  );
}

function DropdownMenuContent({
  className,
  sideOffset = 4,
  collisionPadding: ownPadding,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  const collisionPadding = useOverlayCollisionPadding(ownPadding);
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        className={cn(
          "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-32 max-w-(--radix-dropdown-menu-content-available-width) origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-border-strong bg-popover p-1 text-popover-foreground shadow-md data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none!",
          className,
        )}
        collisionPadding={collisionPadding}
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuGroup({ ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  const Parts = useMenuParts();
  return <Parts.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  const Parts = useMenuParts();
  return (
    <Parts.Item
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none focus:bg-hover focus:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground data-[variant=destructive]:*:[svg]:text-destructive!",
        FOCUS_ENTRY_CLASS,
        className,
      )}
      data-inset={inset}
      data-slot="dropdown-menu-item"
      data-variant={variant}
      {...props}
    />
  );
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  const Parts = useMenuParts();
  return (
    <Parts.CheckboxItem
      checked={checked}
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-none select-none focus:bg-hover focus:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        FOCUS_ENTRY_CLASS,
        className,
      )}
      data-slot="dropdown-menu-checkbox-item"
      {...props}
    >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <Parts.ItemIndicator>
          <CheckIcon className="size-4" />
        </Parts.ItemIndicator>
      </span>

      {children}
    </Parts.CheckboxItem>
  );
}

function DropdownMenuRadioGroup({ ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  const Parts = useMenuParts();
  return <Parts.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  const Parts = useMenuParts();
  return (
    <Parts.RadioItem
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-none select-none focus:bg-hover focus:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        FOCUS_ENTRY_CLASS,
        className,
      )}
      data-slot="dropdown-menu-radio-item"
      {...props}
    >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <Parts.ItemIndicator>
          <CircleIcon className="size-2 fill-current" />
        </Parts.ItemIndicator>
      </span>

      {children}
    </Parts.RadioItem>
  );
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & {
  inset?: boolean;
}) {
  const Parts = useMenuParts();
  return (
    <Parts.Label
      className={cn("px-2 py-1.5 text-sm font-medium data-inset:pl-8", className)}
      data-inset={inset}
      data-slot="dropdown-menu-label"
      {...props}
    />
  );
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  const Parts = useMenuParts();
  return (
    <Parts.Separator
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      data-slot="dropdown-menu-separator"
      {...props}
    />
  );
}

function DropdownMenuSub({ ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  const Parts = useMenuParts();
  return <Parts.Sub data-slot="dropdown-menu-sub" {...props} />;
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
  inset?: boolean;
}) {
  const Parts = useMenuParts();
  return (
    <Parts.SubTrigger
      className={cn(
        "flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none focus:bg-hover focus:text-foreground data-[inset]:pl-8 data-[state=open]:bg-hover data-[state=open]:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        FOCUS_ENTRY_CLASS,
        className,
      )}
      data-inset={inset}
      data-slot="dropdown-menu-sub-trigger"
      {...props}
    >
      {children}

      <ChevronRightIcon className="ml-auto size-4" />
    </Parts.SubTrigger>
  );
}

function DropdownMenuSubContent({
  className,
  collisionPadding: ownPadding,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const collisionPadding = useOverlayCollisionPadding(ownPadding);
  const Parts = useMenuParts();
  const surface = useMenuSurface();
  return (
    <Parts.SubContent
      className={cn(
        surface === "context"
          ? "z-50 max-h-(--radix-context-menu-content-available-height) min-w-32 max-w-[max(0px,min(calc(var(--radix-context-menu-content-available-width,100dvw)_-_var(--viewport-gutter)_-_var(--viewport-gutter)),calc(100dvw_-_var(--viewport-gutter)_-_var(--viewport-gutter))))] origin-(--radix-context-menu-content-transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-border-strong bg-popover p-1 text-popover-foreground shadow-lg data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none!"
          : "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-32 max-w-[max(0px,min(calc(var(--radix-dropdown-menu-content-available-width,100dvw)_-_var(--viewport-gutter)_-_var(--viewport-gutter)),calc(100dvw_-_var(--viewport-gutter)_-_var(--viewport-gutter))))] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border border-border-strong bg-popover p-1 text-popover-foreground shadow-lg data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none!",
        className,
      )}
      collisionPadding={collisionPadding}
      data-slot="dropdown-menu-sub-content"
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
