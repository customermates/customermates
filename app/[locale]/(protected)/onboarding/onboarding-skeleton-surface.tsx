import type { ReactNode } from "react";

import { GridPattern } from "@/components/shared/grid-pattern";
import { cn } from "@/core/utils/cn";

type Props = { children: ReactNode; className?: string; contentClassName?: string };

export function OnboardingSkeletonSurface({ children, className, contentClassName }: Props) {
  return (
    <div className={cn("relative size-full min-h-0 isolate", className)}>
      <GridPattern />

      <div className={cn("relative size-full min-h-0", contentClassName)}>{children}</div>
    </div>
  );
}
