"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import type { NotificationPreferencesDto } from "@/features/notifications/notification.schema";

import { NOTIFICATION_PREFERENCES_ANCHOR } from "@/app/components/notifications/notification-links";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";
import { browserTimeZone } from "@/core/utils/time-zone";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { NOTIFICATION_EMAIL_MODES } from "@/features/notifications/notification.schema";

import { addDaysToIso, dateOfIso, isoDateOf } from "./notification-pause-dates";
import { setNotificationPauseAction, setNotificationPreferencesAction } from "../actions";

type Props = { initial: NotificationPreferencesDto };

type Preference = NotificationPreferencesDto["preferences"][number];

type Answer = Awaited<ReturnType<typeof setNotificationPreferencesAction | typeof setNotificationPauseAction>>;

const PAUSE_DEFAULT_DAYS = 7;
const STACKED_CLASS = "@max-[40rem]/emails:block";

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
      <AppCard className="scroll-mt-20" id={NOTIFICATION_PREFERENCES_ANCHOR}>
        <AppCardHeader className="flex-col items-start gap-1">
          <h2 className="text-base font-semibold">{t("Notifications.preferences.title")}</h2>
        </AppCardHeader>

        <AppCardBody>
          <p className="text-sm text-muted-foreground" data-notification-email-unconfigured="">
            {t("Notifications.preferences.emailNotConfigured")}
          </p>
        </AppCardBody>
      </AppCard>
    );
  }

  return (
    <AppCard className="scroll-mt-20" id={NOTIFICATION_PREFERENCES_ANCHOR}>
      <AppCardHeader className="flex-col items-start gap-1">
        <h2 className="text-base font-semibold">{t("Notifications.preferences.title")}</h2>

        <p className="text-sm text-muted-foreground">{t("Notifications.preferences.description")}</p>
      </AppCardHeader>

      <AppCardBody className="@container/emails">
        <Table className={cn("w-full", STACKED_CLASS)}>
          <TableHeader className="@max-[40rem]/emails:hidden">
            <TableRow>
              <TableHead>{t("Notifications.preferences.kind")}</TableHead>

              <TableHead>{t("Notifications.preferences.title")}</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody className={STACKED_CLASS}>
            {preferences.map((preference) => {
              const kindLabel = t(`Notifications.kinds.${preference.kind}`);

              return (
                <TableRow key={preference.kind} className={STACKED_CLASS} data-notification-kind={preference.kind}>
                  <TableCell className={cn("align-middle whitespace-normal", STACKED_CLASS)}>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-medium">{kindLabel}</span>

                      <p className="text-xs text-muted-foreground">{t(`Notifications.kindHelp.${preference.kind}`)}</p>
                    </div>
                  </TableCell>

                  <TableCell
                    className={cn(
                      "w-px align-middle @max-[40rem]/emails:w-full @max-[40rem]/emails:pt-0 @max-[40rem]/emails:pb-3",
                      STACKED_CLASS,
                    )}
                  >
                    <SegmentedControl
                      idPrefix={`notification-${preference.kind}`}
                      items={NOTIFICATION_EMAIL_MODES.map((mode) => ({
                        value: mode,
                        label: t(`Notifications.emailMode.${mode}`),
                        disabled: pausedUntil !== null,
                        controls: false as const,
                      }))}
                      label={t("Notifications.preferences.modeLabel", { kind: kindLabel })}
                      listClassName="@max-lg/emails:h-auto @max-lg/emails:grid-flow-row @max-lg/emails:[&>*]:h-8 @lg/emails:w-max @lg/emails:auto-cols-max"
                      value={preference.emailMode}
                      onValueChange={(emailMode) => change({ ...preference, emailMode })}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Switch
                checked={pausedUntil !== null}
                id="notification-pause"
                pending={pausing}
                onCheckedChange={togglePause}
              />

              <Label htmlFor="notification-pause">{t("Notifications.preferences.pause")}</Label>
            </div>

            {pausedUntil ? (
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
            ) : null}
          </div>

          <p className="text-xs text-muted-foreground">{t("Notifications.preferences.pauseHelp")}</p>
        </div>
      </AppCardBody>
    </AppCard>
  );
}
