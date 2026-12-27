"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";

import { MessagingProvider } from "@/generated/prisma";

import { MESSAGING_UPSELL_PLAN } from "@/app/components/upsell/plan-upsell-highlights";
import { PlanUpsellNotice } from "@/app/components/upsell/plan-upsell-notice";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { FormInput } from "@/components/forms/form-input";
import { FormInputChips } from "@/components/forms/form-input-chips";
import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { FormSelect } from "@/components/forms/form-select";
import { FormSwitch } from "@/components/forms/form-switch";
import { FormTextarea } from "@/components/forms/form-textarea";
import { AppForm } from "@/components/forms/form-context";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { AppModal, type AppModalActions } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { MeetingScopeChoice } from "./meeting-scope-choice";
import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { Alert } from "@/components/shared/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useRootStore } from "@/core/stores/root-store.provider";
import { MEETING_DURATION_MINUTES } from "@/ee/calendar/meeting-durations";
import { effectivePlanId, getEntitlements } from "@/ee/subscription/entitlements";

export const ScheduleMeetingModal = observer(() => {
  const t = useTranslations();
  const root = useRootStore();
  const store = root.scheduleMeetingModalStore;
  const { form, options, slots, slotsLoading, unavailable } = store;
  const subscription = root.subscriptionStore.subscription;
  const planLocked = subscription != null && !getEntitlements(effectivePlanId(subscription)).messaging;
  const editing = store.editingId !== null;
  const blocked = editing ? null : (options?.blockedReason ?? null);
  const loaded = editing ? store.eventLoaded : options !== null;
  const ready = !unavailable && !planLocked && loaded && blocked === null;
  const title = editing ? t("ScheduleMeeting.editTitle") : t("ScheduleMeeting.title");
  const microsoftEvent = editing && store.provider === MessagingProvider.outlook;
  const modalActions: AppModalActions =
    editing && ready
      ? [
          {
            id: "cancel-meeting",
            anchorId: "schedule-meeting-cancel",
            label: t("ScheduleMeeting.cancelAction"),
            icon: Trash2,
            variant: "destructive",
            disabled: store.isLoading,
            onClick: () => store.setCancelConfirm(true),
          },
        ]
      : [];
  const durations = [...new Set<number>([...MEETING_DURATION_MINUTES, form.durationMinutes])]
    .filter((minutes) => minutes > 0)
    .sort((a, b) => a - b);

  const notice = unavailable ? (
    <Alert
      description={
        unavailable === "demo" ? t("ScheduleMeeting.unavailable.demo") : t("ScheduleMeeting.unavailable.selfHosted")
      }
      role="status"
      variant="info"
    />
  ) : planLocked ? (
    <PlanUpsellNotice
      detail={t("ScheduleMeeting.upsell.detail")}
      id="schedule-meeting"
      plan={MESSAGING_UPSELL_PLAN}
      title={t("ScheduleMeeting.upsell.title", { plan: t(`Subscription.planNames.${MESSAGING_UPSELL_PLAN}`) })}
    />
  ) : blocked ? (
    <Alert
      description={
        blocked === "needsReconnect"
          ? t("ScheduleMeeting.blocked.needsReconnect")
          : t("ScheduleMeeting.blocked.noCalendar")
      }
      role="status"
      variant="warning"
    />
  ) : store.optionsFailed ? (
    <Alert
      description={editing ? t("ScheduleMeeting.eventLoadFailed") : t("ScheduleMeeting.loadFailed")}
      role="alert"
      variant="destructive"
    />
  ) : !loaded ? (
    <div className="flex justify-center py-8">
      <Spinner aria-label={t("Loading.text")} className="size-5" />
    </div>
  ) : null;

  return (
    <AppModal titleInContent actions={modalActions} store={store} title={title}>
      <AppForm store={store}>
        <AppCard className="relative">
          <AppModalHeading title={title} />

          <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            {notice}

            {ready ? (
              <>
                <FormInput required id="title" label={t("ScheduleMeeting.fields.title")} />

                {store.recurring ? (
                  <MeetingScopeChoice
                    disabled={store.isLoading}
                    value={form.scope}
                    onChange={(scope) => store.onChange("scope", scope)}
                  />
                ) : null}

                {store.allDay ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormIsoDatePicker
                      dateOnly
                      required
                      id="date"
                      label={t("ScheduleMeeting.fields.firstDay")}
                      onValueChange={store.setDate}
                    />

                    <FormIsoDatePicker dateOnly required id="endDate" label={t("ScheduleMeeting.fields.lastDay")} />
                  </div>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                      <FormIsoDatePicker
                        dateOnly
                        required
                        id="date"
                        label={t("ScheduleMeeting.fields.date")}
                        onValueChange={store.setDate}
                      />

                      <FormInput required id="time" label={t("ScheduleMeeting.fields.time")} step={900} type="time" />
                    </div>

                    <FormSelect
                      id="durationMinutes"
                      items={durations.map((minutes) => ({
                        value: String(minutes),
                        label: t("ScheduleMeeting.duration", { minutes }),
                      }))}
                      label={t("ScheduleMeeting.fields.duration")}
                      value={String(form.durationMinutes)}
                      onValueChange={(value) => store.setDuration(Number(value))}
                    />

                    <div className="space-y-1.5" data-schedule-meeting-slots="">
                      <p className="text-xs text-muted-foreground">
                        {t("ScheduleMeeting.freeSlots", { timeZone: store.timeZone })}
                      </p>

                      {slotsLoading ? (
                        <Spinner aria-label={t("Loading.text")} className="size-4" />
                      ) : slots.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {slots.map((slot) => (
                            <Button
                              key={slot.startsAt}
                              aria-pressed={store.startsAt === slot.startsAt}
                              size="sm"
                              type="button"
                              variant={store.startsAt === slot.startsAt ? "default" : "secondary"}
                              onClick={() => store.pickSlot(slot)}
                            >
                              {store.slotLabel(slot)}
                            </Button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">{t("ScheduleMeeting.noFreeSlots")}</p>
                      )}
                    </div>
                  </>
                )}

                {options && options.calendars.length > 1 ? (
                  <FormSelect
                    required
                    id="calendarId"
                    items={options.calendars.map((calendar) => ({
                      value: calendar.id,
                      label: calendar.accountLabel ? `${calendar.name} (${calendar.accountLabel})` : calendar.name,
                    }))}
                    label={t("ScheduleMeeting.fields.calendar")}
                  />
                ) : null}

                <FormInputChips
                  arrayMode
                  id="attendees"
                  label={t("ScheduleMeeting.fields.attendees")}
                  placeholder={t("ScheduleMeeting.attendeesPlaceholder")}
                />

                {options?.attendees.length ? (
                  <div className="space-y-1.5" data-schedule-meeting-suggestions="">
                    <p className="text-xs text-muted-foreground">{t("ScheduleMeeting.suggestedAttendees")}</p>

                    <div className="flex flex-wrap gap-1.5">
                      {options.attendees.map(({ email, name }) => {
                        const chosen = form.attendees.includes(email);
                        return (
                          <Button
                            key={email}
                            aria-pressed={chosen}
                            className="max-w-full"
                            size="sm"
                            type="button"
                            variant={chosen ? "default" : "secondary"}
                            onClick={() => store.toggleAttendee(email)}
                          >
                            <span className="truncate">{name ? `${name} (${email})` : email}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <FormInput id="location" label={t("ScheduleMeeting.fields.location")} />

                <FormTextarea id="description" label={t("ScheduleMeeting.fields.description")} rows={3} />

                {editing ? null : <FormSwitch id="videoLink" label={t("ScheduleMeeting.fields.videoLink")} />}

                {microsoftEvent ? (
                  <p className="text-sm text-muted-foreground">{t("ScheduleMeeting.microsoftSendsUpdates")}</p>
                ) : (
                  <FormSwitch
                    id="sendInvites"
                    label={editing ? t("ScheduleMeeting.fields.sendUpdates") : t("ScheduleMeeting.fields.sendInvites")}
                  />
                )}

                {options?.actionLists.length ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormSelect
                      id="followUpTypeId"
                      items={[
                        { value: "none", label: t("ScheduleMeeting.followUpNone") },
                        ...options.actionLists.map((list) => ({ value: list.typeId, label: list.label })),
                      ]}
                      label={t("ScheduleMeeting.fields.followUp")}
                      value={form.followUpTypeId || "none"}
                      onValueChange={(value) => store.setFollowUpList(value === "none" ? "" : value)}
                    />

                    {form.followUpTypeId ? (
                      <FormSelect
                        id="followUpDateFieldId"
                        items={store.followUpFields.map((field) => ({ value: field.id, label: field.label }))}
                        label={t("ScheduleMeeting.fields.followUpDate")}
                      />
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </AppCardBody>

          {ready ? <UnsavedChangesBar anchorScope="schedule-meeting-modal" creating={!editing} store={store} /> : null}
        </AppCard>
      </AppForm>

      <ConfirmDialog
        cancelLabel={t("ScheduleMeeting.keepMeeting")}
        confirmLabel={t("ScheduleMeeting.cancelAction")}
        description={t("ScheduleMeeting.cancelConfirmDescription")}
        open={editing && store.cancelConfirmOpen}
        title={t("ScheduleMeeting.cancelConfirmTitle")}
        onCancel={() => store.setCancelConfirm(false)}
        onConfirm={store.cancelMeeting}
      >
        {store.recurring ? (
          <MeetingScopeChoice
            disabled={store.isLoading}
            value={form.scope}
            onChange={(scope) => store.onChange("scope", scope)}
          />
        ) : null}
      </ConfirmDialog>
    </AppModal>
  );
});
