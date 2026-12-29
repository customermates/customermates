import type { ReactNode, Ref } from "react";

import { ChevronDown } from "lucide-react";

import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

type Props = {
  children: ReactNode;
  className?: string;
  defaultOpen?: boolean;
  id?: string;
  ref?: Ref<HTMLDetailsElement>;
  summary: ReactNode;
  summaryClassName?: string;
};

export function Disclosure({ children, className, defaultOpen = false, id, ref, summary, summaryClassName }: Props) {
  return (
    <details
      ref={ref}
      className={cn("group/disclosure print:details-content:[content-visibility:visible]", className)}
      id={id}
      open={defaultOpen}
    >
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center justify-between gap-4 rounded-[inherit] p-4 text-left text-sm font-medium [&::-webkit-details-marker]:hidden",
          FOCUS_EDGE_CLASS,
          summaryClassName,
        )}
      >
        {summary}

        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-subdued transition-transform group-open/disclosure:rotate-180"
        />
      </summary>

      {children}
    </details>
  );
}
