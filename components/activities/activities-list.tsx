"use client";

import type { ActivityEntryDto } from "@/features/activities/activities.schema";
import type { ReactNode } from "react";

import { MessagingProvider } from "@/generated/prisma";
import { ArrowLeft, ArrowRight, Calendar as CalendarIcon, Clock, Plus } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { useCanonicalColumnLabel } from "@/components/data-view/use-column-label";
import { Icon } from "@/components/shared/icon";
import { Button } from "@/components/ui/button";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { classifyAttachment, PREVIEW_KIND_LABEL } from "@/ee/messaging/attachment-kind";
import { getProviderIcon } from "@/ee/messaging/provider-icon";
import { participantAvatar, isUnipileUnsupportedBody, messageSenderName } from "@/ee/messaging/thread-display";

import { messagePreview } from "@/features/messaging/message-preview";
import {
  auditCategory,
  IdentityAvatar,
  ProviderAvatar,
  TimelineRow,
  TypeBadge,
  useActorViaLabel,
  useSystemActorLabel,
} from "./activities-row";
import { activityEntryKey } from "./activity-entry-key";
import { calendarEventTitle } from "./activity-labels";
import { subjectLabel } from "./change-value-descriptor";
import {
  buildCalendarSubtitle,
  buildMessageSubtitle,
  formatFieldList,
  actorDisplayName,
  resolveMessagePreview,
  resolveMessageSenderName,
  resolveMessageTitle,
} from "./activity-row-labels";
import { eventLabel } from "@/features/event/event-label";

type Props = {
  items: ActivityEntryDto[];
  hasMore: boolean;
  loading: boolean;
  onLoadOlder: () => void;
};

export const ActivitiesList = observer(({ hasMore, items, loading, onLoadOlder }: Props) => {
  const t = useTranslations();
  const systemActorLabel = useSystemActorLabel();
  const actorViaLabel = useActorViaLabel();
  const columnLabel = useCanonicalColumnLabel();
  const { timelineDetailModalStore } = useRootStore();
  const intlStore = useHydratedIntlStore();

  return (
    <>
      <ol className="-mx-2 flex flex-col">
        {items.map((entry, index) => {
          const isLast = index === items.length - 1 && !hasMore;
          const time = intlStore.formatRelativeTime(entry.at);

          if (entry.kind === "calendar_event") {
            const ev = entry.event;
            const duration = `${intlStore.formatTime(ev.startsAt)} – ${intlStore.formatTime(ev.endsAt)}`;
            const subtitle = buildCalendarSubtitle([
              duration,
              ev.location,
              ev.status === "cancelled" ? t("ContactHistory.calendarCancelled") : null,
            ]);
            const organizerName = ev.organizer?.displayName?.trim() || ev.organizer?.email;
            const calendarBadge = (
              <TypeBadge icon={CalendarIcon} label={t("EntityTimeline.types.activities")} tone="calendar" />
            );
            const CalendarProviderIcon = getProviderIcon(ev.provider);

            return (
              <TimelineRow
                key={activityEntryKey(entry)}
                avatar={
                  organizerName ? (
                    <IdentityAvatar badge={calendarBadge} name={organizerName} />
                  ) : (
                    <div className="relative">
                      <span className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
                        <CalendarIcon aria-label={t("EntityTimeline.types.activities")} className="size-4" />
                      </span>

                      {calendarBadge}
                    </div>
                  )
                }
                isFirst={index === 0}
                isLast={isLast}
                subtitle={subtitle}
                time={time}
                title={calendarEventTitle(ev.title, t("ContactHistory.calendarNoTitle"))}
                titleIcon={
                  <CalendarProviderIcon
                    aria-label={t(`Common.providers.${ev.provider}`)}
                    className="text-muted-foreground size-3 shrink-0"
                  />
                }
                onClick={() => timelineDetailModalStore.openWith({ entry })}
              />
            );
          }

          if (entry.kind === "activity") {
            const subtitleValue = entry.payload.headline ?? entry.payload.fullName;

            return (
              <TimelineRow
                key={activityEntryKey(entry)}
                avatar={
                  <ProviderAvatar
                    badge={<TypeBadge icon={Plus} label={t("EntityTimeline.types.activities")} tone="activity" />}
                    label={t("Common.providers.linkedin")}
                    provider={MessagingProvider.linkedin}
                  />
                }
                isFirst={index === 0}
                isLast={isLast}
                subtitle={
                  typeof subtitleValue === "string" && subtitleValue.trim() ? (
                    subtitleValue
                  ) : (
                    <span className="italic opacity-80">{t("Common.providers.linkedin")}</span>
                  )
                }
                time={time}
                title={t("ContactHistory.linkedinConnectionAccepted")}
                onClick={() => timelineDetailModalStore.openWith({ entry })}
              />
            );
          }

          if (entry.kind === "message") {
            const { message, thread, senderIsMine } = entry;
            const isOutbound = message.direction === "outbound";
            const isGroup = thread.type !== "single";
            const providerLabel = t(`Common.providers.${message.provider}`);
            const directionLabel = isOutbound ? t("Inbox.statusSent") : t("Inbox.statusReceived");
            const DirectionIcon = isOutbound ? ArrowRight : ArrowLeft;
            const messageBadge = (
              <TypeBadge icon={DirectionIcon} label={directionLabel} tone={isOutbound ? "sent" : "received"} />
            );
            const senderLabel = messageSenderName(message);
            const senderName = resolveMessageSenderName(
              senderLabel,
              senderIsMine,
              t("Inbox.senderYou"),
              t("Inbox.senderUnknownSender"),
            );
            const title = resolveMessageTitle(isGroup, thread.label, senderName);
            const rawPreview = messagePreview(message);
            const preview = resolveMessagePreview(rawPreview, isUnipileUnsupportedBody(rawPreview));
            const firstAttachment = message.attachmentsMeta[0];
            const attachmentKindLabel = message.isDeleted
              ? t("Inbox.messageDeleted")
              : !preview && firstAttachment
                ? t(PREVIEW_KIND_LABEL[classifyAttachment(firstAttachment)])
                : null;
            const subtitleModel = buildMessageSubtitle({
              preview,
              isGroup,
              senderIsMine,
              senderName,
              youPrefix: t("Inbox.youPrefix"),
              attachmentKindLabel,
            });

            let subtitle: ReactNode;
            if (subtitleModel.kind === "prefixedPreview") {
              subtitle = (
                <>
                  <span className="font-semibold">{subtitleModel.prefix} </span>

                  {subtitleModel.preview}
                </>
              );
            } else if (subtitleModel.kind === "preview") subtitle = subtitleModel.preview;
            else if (subtitleModel.kind === "attachmentKind") subtitle = subtitleModel.label;
            else subtitle = <span className="italic opacity-80">{t("Inbox.attachmentUnsupported")}</span>;

            const MessageProviderIcon = getProviderIcon(message.provider);

            return (
              <TimelineRow
                key={activityEntryKey(entry)}
                avatar={
                  <IdentityAvatar
                    badge={messageBadge}
                    name={senderLabel || title}
                    src={participantAvatar(message.sender)}
                  />
                }
                isFirst={index === 0}
                isLast={isLast}
                subtitle={subtitle}
                time={time}
                title={title}
                titleIcon={
                  <MessageProviderIcon aria-label={providerLabel} className="text-muted-foreground size-3 shrink-0" />
                }
                onClick={() => timelineDetailModalStore.openWith({ entry })}
              />
            );
          }

          if (entry.kind === "record") {
            const changes = entry.changes;
            const category = auditCategory(entry.event);
            const actorName = actorDisplayName(entry.actor, systemActorLabel);
            const fields = formatFieldList(
              [
                ...(changes?.fields ?? []).map((field) => field.after?.label ?? field.before?.label ?? ""),
                ...(changes?.related ?? []).map((relation) => relation.label),
              ].filter(Boolean),
            );
            return (
              <TimelineRow
                key={activityEntryKey(entry)}
                avatar={
                  <IdentityAvatar
                    badge={<TypeBadge icon={category.icon} label={eventLabel(t, entry.event)} tone={category.tone} />}
                    name={[entry.actor.firstName, entry.actor.lastName]}
                    src={entry.actor.avatarUrl}
                    system={entry.actor.system}
                  />
                }
                isFirst={index === 0}
                isLast={isLast}
                subject={entry.records.primary?.label}
                subtitle={fields || eventLabel(t, entry.event)}
                time={time}
                title={actorName}
                titleSuffix={
                  changes?.confirmation ? t("EntityTimeline.confirmedWithPasskey") : actorViaLabel(entry.actor)
                }
                onClick={() => timelineDetailModalStore.openWith({ entry })}
              />
            );
          }

          const actorName = actorDisplayName(entry.actor, systemActorLabel);
          const isRecordSnapshot =
            entry.kind === "audit" && !entry.event.endsWith(".created") && entry.changes.some((c) => "snapshot" in c);
          const fields = isRecordSnapshot
            ? ""
            : formatFieldList(
                entry.changes.map(
                  (change) =>
                    change.label ??
                    (entry.kind === "configuration" && typeof change.current === "string"
                      ? change.current
                      : columnLabel(change.field)),
                ),
              );
          const category = auditCategory(entry.event);
          const subject =
            entry.kind === "audit" && entry.subject ? subjectLabel(entry.subject, t("RecordModel.member")) : null;

          return (
            <TimelineRow
              key={activityEntryKey(entry)}
              avatar={
                <IdentityAvatar
                  badge={<TypeBadge icon={category.icon} label={eventLabel(t, entry.event)} tone={category.tone} />}
                  name={[entry.actor.firstName, entry.actor.lastName]}
                  src={entry.actor.avatarUrl}
                  system={entry.actor.system}
                />
              }
              isFirst={index === 0}
              isLast={isLast}
              subject={subject}
              subtitle={fields || eventLabel(t, entry.event)}
              time={time}
              title={actorName}
              titleSuffix={actorViaLabel(entry.actor)}
              onClick={() => timelineDetailModalStore.openWith({ entry })}
            />
          );
        })}
      </ol>

      {hasMore && (
        <div className="flex justify-center pt-2">
          <Button disabled={loading} size="sm" type="button" variant="ghost" onClick={onLoadOlder}>
            {t("EntityTimeline.loadOlder")}
          </Button>
        </div>
      )}
    </>
  );
});

export function TimelineNotice({ label }: { label: string }) {
  return <p className="bg-muted text-muted-foreground mb-2 rounded-md px-3 py-2 text-xs">{label}</p>;
}

export function TimelineEmptyState({ label }: { label: string }) {
  return (
    <div className="border-border bg-card text-muted-foreground flex items-center gap-2 rounded-md border px-4 py-6 text-sm">
      <Icon className="size-3.5" icon={Clock} />

      <span>{label}</span>
    </div>
  );
}
