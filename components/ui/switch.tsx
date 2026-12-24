"use client";

import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";

import { cn } from "@/core/utils/cn";
import { FOCUS_LINE_CLASS } from "./focus-line";

function Switch({
  className,
  pending = false,
  size = "default",
  onCheckedChange,
  ...props
}: Omit<React.ComponentProps<typeof SwitchPrimitive.Root>, "onCheckedChange"> & {
  onCheckedChange?: (checked: boolean) => void;
  pending?: boolean;
  size?: "sm" | "default";
}) {
  return (
    <SwitchPrimitive.Root
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      className={cn(
        "peer group/switch inline-flex shrink-0 items-center rounded-full border border-transparent shadow-xs transition-all outline-none aria-[readonly=true]:cursor-default aria-[readonly=true]:shadow-none disabled:cursor-not-allowed disabled:border-border disabled:shadow-none disabled:opacity-100 disabled:data-[state=checked]:bg-primary/60 disabled:data-[state=unchecked]:bg-muted-foreground/40 aria-disabled:cursor-not-allowed aria-disabled:border-border aria-disabled:shadow-none aria-disabled:data-[state=checked]:bg-primary/60 aria-disabled:data-[state=unchecked]:bg-muted-foreground/40 data-[size=default]:h-[1.15rem] data-[size=default]:w-8 data-[size=sm]:h-3.5 data-[size=sm]:w-6 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
        FOCUS_LINE_CLASS,
        className,
      )}
      data-size={size}
      data-slot="switch"
      onCheckedChange={pending ? undefined : onCheckedChange}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0 dark:data-[state=checked]:bg-primary-foreground dark:data-[state=unchecked]:bg-foreground",
        )}
        data-slot="switch-thumb"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
