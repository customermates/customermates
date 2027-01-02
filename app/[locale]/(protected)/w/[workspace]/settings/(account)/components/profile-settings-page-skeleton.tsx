import {
  SettingsFieldSkeleton,
  SettingsFormSkeleton,
  SettingsPanelSkeleton,
  SettingsRowSkeleton,
} from "@/components/forms/settings-form-skeleton";
import { SkeletonShape as Shape } from "@/components/page-state/skeleton-shape";
import { SettingsPanelField, SettingsPanelRow } from "@/components/shared/settings-panel";

const NOTIFICATION_ROWS = [0, 1, 2, 3];

export function ProfileSettingsPageSkeleton({ animated = true }: { animated?: boolean }) {
  return (
    <SettingsFormSkeleton data-profile-settings-page-skeleton animated={animated}>
      <SettingsPanelSkeleton animated={animated}>
        <SettingsPanelRow data-profile-settings-avatar="">
          <Shape animated={animated} className="size-16 shrink-0 rounded-lg" />

          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Shape breathe animated={animated} className="h-4 w-32 max-w-full" />

            <Shape animated={animated} className="h-3 w-48 max-w-full" motionPhase={1} />

            <div className="flex flex-wrap gap-2">
              <Shape animated={animated} className="h-5 w-16 rounded-full" motionPhase={2} />

              <Shape animated={animated} className="h-5 w-14 rounded-full" motionPhase={2} />

              <Shape animated={animated} className="h-5 w-20 rounded-full" motionPhase={3} />
            </div>
          </div>
        </SettingsPanelRow>

        <SettingsPanelField className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SettingsFieldSkeleton short animated={animated} />

          <SettingsFieldSkeleton short animated={animated} />
        </SettingsPanelField>

        <SettingsPanelField>
          <SettingsFieldSkeleton short animated={animated} />
        </SettingsPanelField>
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsPanelField>
          <SettingsFieldSkeleton description animated={animated} />
        </SettingsPanelField>

        <SettingsPanelField>
          <SettingsFieldSkeleton description animated={animated} />
        </SettingsPanelField>

        <SettingsPanelField>
          <SettingsFieldSkeleton short animated={animated} />
        </SettingsPanelField>
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        {NOTIFICATION_ROWS.map((row) => (
          <SettingsRowSkeleton key={row} action animated={animated} motionPhase={2} />
        ))}
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton action animated={animated} motionPhase={3} />
      </SettingsPanelSkeleton>
    </SettingsFormSkeleton>
  );
}
