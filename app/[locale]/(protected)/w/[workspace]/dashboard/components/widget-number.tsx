"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/core/utils/cn";

type Props = {
  value: string;
  exact: string;
  color: string;
};

export function WidgetNumber({ value, exact, color }: Props) {
  const compacted = value !== exact;
  const headline = compacted ? (
    <button
      aria-label={exact}
      className="max-w-full cursor-pointer truncate rounded-sm text-left"
      data-slot="widget-number-value"
      type="button"
    >
      {value}
    </button>
  ) : (
    <span data-slot="widget-number-value">{value}</span>
  );
  return (
    <div className="@container flex min-h-0 min-w-0 flex-col gap-1" data-slot="widget-number">
      <p
        className={cn(
          "min-h-[1em] max-w-full font-medium leading-tight tracking-tight tabular-nums",
          !compacted && "truncate",
        )}
        style={{ color, fontSize: `min(2rem, ${(150 / Math.max(value.length, 1)).toFixed(2)}cqw)` }}
      >
        {compacted ? (
          <Tooltip>
            <TooltipTrigger asChild>{headline}</TooltipTrigger>

            <TooltipContent className="tabular-nums" side="bottom">
              {exact}
            </TooltipContent>
          </Tooltip>
        ) : (
          headline
        )}
      </p>
    </div>
  );
}
