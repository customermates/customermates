"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import type { NotificationPreferencesDto } from "@/features/notifications/notification.schema";

import { NOTIFICATION_PREFERENCES_ANCHOR } from "@/app/components/notifications/notification-links";
import { fieldHintId } from "@/components/forms/field-ids";
import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { SettingsPanel, SettingsPanelMessage, SettingsPanelSetting } from "@/components/shared/settings-panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { browserTimeZone } from "@/core/utils/time-zone";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { NOTIFICATION_EMAIL_MODES } from "@/features/notifications/notification.schema";

import { addDaysToIso, dateOfIso, isoDateOf } from "./notification-pause-dates";
import { setNotificationPauseAction, setNotificationPreferencesAction } from "../actions";

type Props = { initial: NotificationPreferencesDto };

type Preference = NotificationPreferencesDto["preferences"][number];

type Answer = Awaited<ReturnType<typeof setNotificationPreferencesAction | typeof setNotificationPauseAction>>;

const PAUSE_DEFAULT_DAYS = 7;
const PAUSE_SWITCH_ID = "notification-pause";

function withChoice(preferences: Preference[], choice: Preference) {
  return preferences.map((item) => (item.kind === choice.kind ? choice : item));
}

export function NotificationPreferencesCard({ initial }: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const [saved, setSaved] = useState(initial.preferences);
  const [preferences, showChoice] = useOptimistic(saved, withChoice);
  const [pausedUntil, setPausedUntil] = useState(initial.pausedUntil);
  const [, startChoice] = useTransition();
  const [pausing, startPause] = useTransition();

  const save = async (action: () => Promise<Answer>, messageOf: (saved: NotificationPreferencesDto) => string) => {
    try {
      const result = await action();
      if (!result.ok) {
        toastZodErrorTree(result.error);
        return;
      }
      setSaved(result.data.preferences);
      setPausedUntil(result.data.pausedUntil);
      toast.success(messageOf(result.data));
    } catch (error) {
      reportApplicationError(error);
    }
  };

  const change = (choice: Preference) => {
    startChoice(async () => {
      showChoice(choice);
      await save(
        () => setNotificationPreferencesAction({ preferences: [choice] }),
        () => t("Common.notifications.updated"),
      );
    });
  };

  const formatDate = (until: string) => intlStore.formatDescriptiveLongDate(dateOfIso(until));

  const savePause = (until: string | null) => {
    startPause(() =>
      save(
        () => setNotificationPauseAction({ until, timeZone: browserTimeZone() }),
        ({ pausedUntil }) =>
          pausedUntil
            ? t("Notifications.preferences.pauseOn", { date: formatDate(pausedUntil) })
            : t("Notifications.preferences.pauseOff"),
      ),
    );
  };

  const togglePause = (on: boolean) => {
    savePause(on ? addDaysToIso(isoDateOf(new Date()), PAUSE_DEFAULT_DAYS) : null);
  };

  const moveEnd = (until: string | undefined) => {
    if (until && until !== pausedUntil) savePause(until);
  };

  if (initial.emailConfigured === false) {
    return (
      <SettingsPanel id={NOTIFICATION_PREFERENCES_ANCHOR} title={t("Notifications.preferences.title")}>
        <SettingsPanelMessage>
          <span data-notification-email-unconfigured="">{t("Notifications.preferences.emailNotConfigured")}</span>
        </SettingsPanelMessage>
      </SettingsPanel>
    );
  }

  return (
    <SettingsPanel
      description={t("Notifications.preferences.description")}
      id={NOTIFICATION_PREFERENCES_ANCHOR}
      title={t("Notifications.preferences.title")}
    >
      {preferences.map((preference) => {
        const kindLabel = t(`Notifications.kinds.${preference.kind}`);
        const choiceId = `notification-${preference.kind}`;

        return (
          <SettingsPanelSetting
            key={preference.kind}
            data-notification-kind={preference.kind}
            hint={t(`Notifications.kindHelp.${preference.kind}`)}
            hintId={fieldHintId(choiceId)}
            label={kindLabel}
          >
            <SegmentedControl
              className="w-full @lg/panel:w-fit"
              describedBy={fieldHintId(choiceId)}
              idPrefix={choiceId}
              items={NOTIFICATION_EMAIL_MODES.map((mode) => ({
                value: mode,
                label: t(`Notifications.emailMode.${mode}`),
                disabled: pausedUntil !== null,
                controls: false as const,
              }))}
              label={t("Notifications.preferences.modeLabel", { kind: kindLabel })}
              listClassName="@max-lg/panel:h-auto @max-lg/panel:grid-flow-row @max-lg/panel:[&>*]:h-8 @lg/panel:w-max @lg/panel:auto-cols-max"
              value={preference.emailMode}
              onValueChange={(emailMode) => change({ ...preference, emailMode })}
            />
          </SettingsPanelSetting>
        );
      })}

      <SettingsPanelSetting
        aria-label={t("Notifications.preferences.pause")}
        hint={t("Notifications.preferences.pauseHelp")}
        htmlFor={PAUSE_SWITCH_ID}
        label={t("Notifications.preferences.pause")}
        role="group"
      >
        <Switch
          aria-describedby={fieldHintId(PAUSE_SWITCH_ID)}
          checked={pausedUntil !== null}
          className="@xl/panel:order-last"
          id={PAUSE_SWITCH_ID}
          pending={pausing}
          onCheckedChange={togglePause}
        />

        {pausedUntil ? (
          <div className="basis-full @xl/panel:basis-auto">
            <FormIsoDatePicker
              className="w-56"
              clearable={false}
              id="notification-pause-until"
              label={null}
              min={addDaysToIso(isoDateOf(new Date()), 1)}
              placeholder={t("Notifications.preferences.pauseDate")}
              value={pausedUntil}
              onValueChange={moveEnd}
            />
          </div>
        ) : null}
      </SettingsPanelSetting>
    </SettingsPanel>
  );
}
