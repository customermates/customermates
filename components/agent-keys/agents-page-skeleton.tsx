import {
  SettingsFormSkeleton,
  SettingsHeadingSkeleton,
  SettingsPanelSkeleton,
  SettingsRowSkeleton,
} from "@/components/forms/settings-form-skeleton";
import { SkeletonShape as Shape } from "@/components/page-state/skeleton-shape";

const RUNTIME_PHASES = [1, 2, 3] as const;

export function AgentsPageSkeleton({ animated = true }: { animated?: boolean }) {
  return (
    <SettingsFormSkeleton data-agents-page-skeleton animated={animated}>
      <div className="flex flex-col gap-3">
        <SettingsHeadingSkeleton animated={animated} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {RUNTIME_PHASES.map((phase) => (
            <div key={phase} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
              <Shape animated={animated} className="size-10 rounded-xl" motionPhase={phase} />

              <div className="flex flex-col gap-0.5">
                <Shape breathe animated={animated} className="my-1 h-3 w-24" motionPhase={phase} />

                <Shape animated={animated} className="my-1 h-2 w-4/5" motionPhase={phase} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <SettingsPanelSkeleton animated={animated}>
        <SettingsRowSkeleton action animated={animated} pictureClassName="size-6 rounded-full" />
      </SettingsPanelSkeleton>
    </SettingsFormSkeleton>
  );
}
