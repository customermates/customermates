import {
  SettingsFormSkeleton,
  SettingsPanelSkeleton,
  SettingsRowSkeleton,
} from "@/components/forms/settings-form-skeleton";
import { SkeletonShape as Shape } from "@/components/page-state/skeleton-shape";

const PANELS = ["inbox", "apps"] as const;

export function ConnectedAccountsPageSkeleton({ animated = true }: { animated?: boolean }) {
  return (
    <SettingsFormSkeleton animated={animated} data-skeleton-view="rows">
      <Shape animated={animated} className="h-9 w-72 max-w-full rounded-lg" />

      {PANELS.map((panel) => (
        <SettingsPanelSkeleton key={panel} animated={animated}>
          <SettingsRowSkeleton animated={animated} motionPhase={1} pictureClassName="size-10 rounded-xl" />

          <SettingsRowSkeleton animated={animated} motionPhase={2} pictureClassName="size-10 rounded-xl" />
        </SettingsPanelSkeleton>
      ))}
    </SettingsFormSkeleton>
  );
}
