"use client";

import type { ComponentProps, ReactNode } from "react";

import { isValidElement, useRef } from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsTruncated } from "@/hooks/use-is-truncated";
import { cn } from "@/core/utils/cn";

const chipVariants = cva("", {
  variants: {
    size: {
      sm: "px-1.5 py-0.5 text-micro h-5.5 [&>svg]:size-3",
      md: "px-2 py-0.5 text-xs h-6.5 [&>svg]:size-3.5",
      lg: "px-2.5 py-0.5 text-sm h-7.5 [&>svg]:size-4",
      inline: "h-[1lh] gap-1 px-1 py-0 align-top text-[length:inherit] [&>svg]:size-[1em]",
    },
  },
  defaultVariants: {
    size: "sm",
  },
});

const NEUTRAL_CHIP_VARIANTS = new Set(["secondary", "outline", "ghost", "link"]);
const TINTED_CHIP_PARTS_CLASS_NAME = "[&_[data-chip-part]]:text-current/70";

type BadgeVariant = ComponentProps<typeof Badge>["variant"];
type ChipVariant = BadgeVariant | "ink";

type Props = Omit<ComponentProps<typeof Badge>, "children" | "variant"> & {
  variant?: ChipVariant;
  children: ReactNode;
  startContent?: ReactNode;
  endContent?: ReactNode;
  tooltip?: ReactNode;
  focusableTooltip?: boolean;
} & VariantProps<typeof chipVariants>;

function badgeVariant(variant: ChipVariant): BadgeVariant {
  if (variant === "default") return "blue";
  return variant === "ink" ? "default" : variant;
}

function labelText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(labelText).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? labelText(node.props.children) : "";
}

export function AppChip({
  children,
  className,
  variant = "secondary",
  size = "sm",
  startContent,
  endContent,
  tooltip,
  focusableTooltip = false,
  interactive,
  tabIndex,
  ...props
}: Props) {
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const isTruncated = useIsTruncated(labelRef, children);
  const label = labelText(children);
  const addsInformation = tooltip != null && tooltip !== label;
  const showTooltip = addsInformation || (isTruncated && label !== "");
  const keyboardTooltipTabIndex = focusableTooltip && !interactive && isTruncated && showTooltip ? 0 : undefined;

  const chip = (
    <Badge
      className={cn(
        "rounded-md shrink min-w-0 w-auto max-w-full",
        chipVariants({ size }),
        !NEUTRAL_CHIP_VARIANTS.has(variant ?? "secondary") && TINTED_CHIP_PARTS_CLASS_NAME,
        className,
      )}
      data-slot="badge"
      interactive={interactive}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a truncated, noninteractive chip needs a keyboard focus target for its tooltip
      tabIndex={tabIndex ?? keyboardTooltipTabIndex}
      variant={badgeVariant(variant)}
      {...props}
    >
      {startContent}

      <span ref={labelRef} className="truncate min-w-0">
        {children}
      </span>

      {endContent}
    </Badge>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>

      {showTooltip && <TooltipContent className="max-w-xs">{addsInformation ? tooltip : label}</TooltipContent>}
    </Tooltip>
  );
}
