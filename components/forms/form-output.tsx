import type { ComponentProps, ReactNode } from "react";

import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

type Props = Omit<ComponentProps<"div">, "children"> & {
  children: ReactNode;
};

export function FormOutput({ children, className, ...props }: Props) {
  return (
    <div
      {...props}
      aria-readonly="true"
      className={cn(
        "flex min-h-9 w-full min-w-0 cursor-[inherit] items-center rounded-md border border-input bg-input-background px-3 py-1.5 text-sm text-foreground shadow-xs",
        FOCUS_EDGE_CLASS,
        className,
      )}
      data-field-state="read-only"
      role="textbox"
      tabIndex={0}
    >
      {children}
    </div>
  );
}
