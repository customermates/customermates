import * as React from "react";

import { cn } from "@/core/utils/cn";
import { FOCUS_EDGE_CLASS } from "./focus-line";

export const TEXTAREA_CLASS_NAME = `flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-input-background px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground read-only:cursor-[inherit] disabled:cursor-not-allowed disabled:opacity-100 aria-invalid:border-destructive md:text-sm ${FOCUS_EDGE_CLASS}`;

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(TEXTAREA_CLASS_NAME, className)} data-slot="textarea" {...props} />;
}

export { Textarea };
