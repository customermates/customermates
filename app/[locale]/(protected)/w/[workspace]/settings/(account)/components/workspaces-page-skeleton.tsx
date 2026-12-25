import {
  SettingsFormSkeleton,
  SettingsPanelSkeleton,
  SettingsRowSkeleton,
} from "@/components/forms/settings-form-skeleton";

const ROW_PHASES = [1, 2, 3] as const;

export function WorkspacesPageSkeleton({ animated = true }: { animated?: boolean }) {
  return (
    <SettingsFormSkeleton animated={animated} data-skeleton-view="rows">
      <SettingsPanelSkeleton animated={animated}>
        {ROW_PHASES.map((phase) => (
          <SettingsRowSkeleton
            key={phase}
            action
            animated={animated}
            motionPhase={phase}
            pictureClassName="size-10 rounded-xl"
          />
        ))}
      </SettingsPanelSkeleton>
    </SettingsFormSkeleton>
  );
}
