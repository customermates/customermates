"use client";

import type { RoutineSchedulePreset } from "@/ee/routines/routine-schedule-preset";
import type { AutomationDraft } from "./automation-draft";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import {
  ROUTINE_SCHEDULE_PRESETS,
  ROUTINE_WEEKDAY_KEYS,
  cronForSchedule,
  describeRoutineSchedule,
  scheduleFromCron,
} from "@/ee/routines/routine-schedule-preset";

import { Choose, FieldRow, Labeled, TimeZonePicker } from "./automation-builder-fields";

type Props = {
  trigger: AutomationDraft["trigger"];
  errorId?: string;
  onChange: (patch: Partial<AutomationDraft["trigger"]>) => void;
};

const PRESETS: readonly RoutineSchedulePreset[] = [...ROUTINE_SCHEDULE_PRESETS, "custom"];
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ id: String(hour), label: String(hour).padStart(2, "0") }));
const MINUTES = Array.from({ length: 12 }, (_, step) => ({
  id: String(step * 5),
  label: String(step * 5).padStart(2, "0"),
}));
const DAYS_OF_MONTH = Array.from({ length: 28 }, (_, index) => ({ id: String(index + 1), label: String(index + 1) }));

export const AutomationScheduleFields = observer(function AutomationScheduleFields({
  trigger,
  errorId,
  onChange,
}: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const choose = t("AutomationRules.builder.choose");
  const schedule = scheduleFromCron(trigger.cronExpression);
  const [custom, setCustom] = useState(schedule.preset === "custom");
  const preset: RoutineSchedulePreset = custom ? "custom" : schedule.preset;
  const set = (patch: Partial<typeof schedule>) =>
    onChange({ cronExpression: cronForSchedule({ ...schedule, ...patch }) });
  const choosePreset = (next: RoutineSchedulePreset) => {
    setCustom(next === "custom");
    if (next !== "custom") set({ preset: next });
  };
  const minuteItems = MINUTES.some((item) => item.id === String(schedule.minute))
    ? MINUTES
    : [...MINUTES, { id: String(schedule.minute), label: String(schedule.minute).padStart(2, "0") }];

  return (
    <div className="flex flex-col gap-3" data-automation-schedule={trigger.cronExpression}>
      <FieldRow>
        <Labeled label={t("AutomationRules.builder.schedule")}>
          <Choose
            items={PRESETS.map((item) => ({
              id: item,
              label:
                item === "custom" ? t("AutomationRules.builder.scheduleCustom") : t(`RoutineSchedulePreset.${item}`),
            }))}
            label={t("AutomationRules.builder.schedule")}
            placeholder={choose}
            value={preset}
            onChange={(next) => choosePreset(next as RoutineSchedulePreset)}
          />
        </Labeled>

        {preset === "weekly" && (
          <Labeled label={t("Common.inputs.scheduleWeekday")}>
            <Choose
              items={ROUTINE_WEEKDAY_KEYS.map((key, index) => ({
                id: String(index),
                label: t(`RoutineWeekday.${key}`),
              }))}
              label={t("Common.inputs.scheduleWeekday")}
              placeholder={choose}
              value={String(schedule.weekday)}
              onChange={(weekday) => set({ weekday: Number(weekday) })}
            />
          </Labeled>
        )}

        {preset === "monthly" && (
          <Labeled label={t("Common.inputs.scheduleDayOfMonth")}>
            <Choose
              items={DAYS_OF_MONTH}
              label={t("Common.inputs.scheduleDayOfMonth")}
              placeholder={choose}
              value={String(schedule.dayOfMonth)}
              onChange={(dayOfMonth) => set({ dayOfMonth: Number(dayOfMonth) })}
            />
          </Labeled>
        )}

        {(preset === "daily" || preset === "weekly" || preset === "monthly") && (
          <Labeled label={t("Common.inputs.scheduleHour")}>
            <Choose
              items={HOURS}
              label={t("Common.inputs.scheduleHour")}
              placeholder={choose}
              value={String(schedule.hour)}
              onChange={(hour) => set({ hour: Number(hour) })}
            />
          </Labeled>
        )}

        {(preset === "hourly" || preset === "daily" || preset === "weekly" || preset === "monthly") && (
          <Labeled label={t("Common.inputs.scheduleMinute")}>
            <Choose
              items={minuteItems}
              label={t("Common.inputs.scheduleMinute")}
              placeholder={choose}
              value={String(schedule.minute)}
              onChange={(minute) => set({ minute: Number(minute) })}
            />
          </Labeled>
        )}

        {preset === "custom" && (
          <Labeled label={t("AutomationRules.builder.cronExpression")}>
            <Input
              aria-describedby={errorId}
              aria-invalid={errorId ? true : undefined}
              placeholder="0 9 * * 1-5"
              value={trigger.cronExpression}
              onChange={(event) => onChange({ cronExpression: event.target.value })}
            />
          </Labeled>
        )}

        <Labeled label={t("AutomationRules.builder.timezone")}>
          <TimeZonePicker
            label={t("AutomationRules.builder.timezone")}
            value={trigger.timezone}
            onChange={(timezone) => onChange({ timezone })}
          />
        </Labeled>
      </FieldRow>

      <p className="text-xs text-muted-foreground">
        {t("AutomationRules.builder.scheduleSummary", {
          schedule: describeRoutineSchedule(trigger.cronExpression, t, (date) => intlStore.formatTime(date)),
          timezone: trigger.timezone || "UTC",
        })}
      </p>
    </div>
  );
});
