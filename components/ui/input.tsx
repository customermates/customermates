import * as React from "react";

import { cn } from "@/core/utils/cn";
import { FOCUS_EDGE_CLASS } from "./focus-line";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-input bg-input-background px-3 py-1.5 text-base shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground md:text-sm",
        "read-only:cursor-[inherit] disabled:cursor-not-allowed disabled:opacity-100 aria-invalid:border-destructive",
        FOCUS_EDGE_CLASS,
        className,
      )}
      data-slot="input"
      type={type}
      {...props}
    />
  );
}

export { Input };
