import type { ComponentProps, ReactNode } from "react";

import { SkeletonShape as Shape, type SkeletonMotionPhase } from "@/components/page-state/skeleton-shape";
import { SETTINGS_PAGE_CLASS } from "@/components/shared/settings-page";
import { SETTINGS_PANEL_CARD_CLASS, SettingsPanelRow } from "@/components/shared/settings-panel";
import { cn } from "@/core/utils/cn";

type Props = ComponentProps<"div"> & { animated?: boolean };

export function SettingsFieldSkeleton({
  animated,
  description = false,
  short = false,
}: {
  animated: boolean;
  description?: boolean;
  short?: boolean;
}) {
  return (
    <div data-settings-field className="space-y-1.5">
      <Shape breathe animated={animated} className={cn("h-3", short ? "w-20" : "w-28")} />

      <Shape animated={animated} className="h-9 w-full rounded-md" motionPhase={1} />

      {description ? <Shape animated={animated} className="h-3 w-4/5" motionPhase={2} /> : null}
    </div>
  );
}

export function SettingsHeadingSkeleton({ animated }: { animated: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <Shape breathe animated={animated} className="my-1.5 h-4 w-32" />

      <Shape animated={animated} className="my-1 h-3 w-4/5" motionPhase={1} />
    </div>
  );
}

export function SettingsPanelSkeleton({ animated, children }: { animated: boolean; children: ReactNode }) {
  return (
    <div data-settings-panel-skeleton className="flex flex-col gap-3">
      <SettingsHeadingSkeleton animated={animated} />

      <div className={SETTINGS_PANEL_CARD_CLASS}>{children}</div>
    </div>
  );
}

export function SettingsRowSkeleton({
  action = false,
  animated,
  motionPhase = 1,
  pictureClassName,
}: {
  action?: boolean;
  animated: boolean;
  motionPhase?: SkeletonMotionPhase;
  pictureClassName?: string;
}) {
  return (
    <SettingsPanelRow>
      {pictureClassName ? (
        <Shape animated={animated} className={cn("shrink-0", pictureClassName)} motionPhase={motionPhase} />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Shape breathe animated={animated} className="my-1 h-3 w-40 max-w-full" motionPhase={motionPhase} />

        <Shape animated={animated} className="my-1 h-2 w-56 max-w-full" motionPhase={motionPhase} />
      </div>

      {action ? <Shape animated={animated} className="h-8 w-20 shrink-0 rounded-md" motionPhase={motionPhase} /> : null}
    </SettingsPanelRow>
  );
}

export function SettingsFormSkeleton({ animated = true, children, className, ...props }: Props) {
  return (
    <div
      aria-hidden="true"
      className={cn(SETTINGS_PAGE_CLASS, className)}
      data-page-skeleton-empty={!animated || undefined}
      data-page-skeleton-loading={animated || undefined}
      data-skeleton-kind="settings"
      data-skeleton-view="form"
      {...props}
    >
      {children}
    </div>
  );
}
