import {
  SettingsFieldSkeleton,
  SettingsFormSkeleton,
  SettingsPanelSkeleton,
  SettingsRowSkeleton,
} from "@/components/forms/settings-form-skeleton";
import { SettingsPanelField } from "@/components/shared/settings-panel";

export function WorkspaceGeneralPageSkeleton({ animated = true }: { animated?: boolean }) {
  return (
    <SettingsFormSkeleton data-workspace-general-page-skeleton animated={animated}>
      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton animated={animated} pictureClassName="size-16 rounded-lg" />

        <SettingsPanelField>
          <SettingsFieldSkeleton description animated={animated} />
        </SettingsPanelField>

        <SettingsPanelField>
          <SettingsFieldSkeleton description animated={animated} />
        </SettingsPanelField>
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton action animated={animated} motionPhase={2} />
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsPanelField>
          <SettingsFieldSkeleton description animated={animated} />
        </SettingsPanelField>

        <SettingsPanelField>
          <SettingsFieldSkeleton short animated={animated} />
        </SettingsPanelField>
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton animated={animated} motionPhase={3} />
      </SettingsPanelSkeleton>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton action animated={animated} motionPhase={3} />

        <SettingsRowSkeleton action animated={animated} motionPhase={3} />
      </SettingsPanelSkeleton>
    </SettingsFormSkeleton>
  );
}
