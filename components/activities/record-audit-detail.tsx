"use client";

import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ActivityEntryDto } from "@/features/activities/activities.schema";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import {
  DetailHeader,
  IdentityAvatar,
  TypeBadge,
  auditCategory,
  useActorViaLabel,
  useSystemActorLabel,
} from "./activities-row";
import { actorDisplayName } from "./activity-row-labels";
import { auditChangeKind, ChangeRow, ChangeValue, FieldChangeRow } from "./change-value";
import { serializeJSONToMarkdown } from "@/core/rich-text/markdown";
import { membersDescriptor, recordsDescriptor, recordValueDescriptor } from "./change-value-descriptor";
import { hasNotesDiff, NotesDiff } from "./notes-diff";
import { eventLabel } from "@/features/event/event-label";

type FieldSide = Extract<ActivityEntryDto, { kind: "record" }>["changes"]["fields"][number]["before"];

function parseDocument(side: FieldSide): unknown {
  if (side?.value.state !== "value" || side.value.value.kind !== "richText") return null;
  try {
    return JSON.parse(side.value.value.documentJson) as unknown;
  } catch {
    return null;
  }
}

type Entry = Omit<Extract<ActivityEntryDto, { kind: "record" }>, "event" | "kind"> & { event: string };

export function RecordAuditDetail({ entry }: { entry: Entry }) {
  const t = useTranslations();
  const systemActorLabel = useSystemActorLabel();
  const actorViaLabel = useActorViaLabel();
  const intl = useHydratedIntlStore();
  const category = auditCategory(entry.event);
  const kind = auditChangeKind(entry.event);
  const { confirmation, identities } = entry.changes;
  const unlistedLinks =
    entry.changes.links.length -
    entry.changes.related.reduce((count, relation) => count + relation.before.length + relation.after.length, 0);
  const typeId = entry.changes.ref.typeId;
  const formerMember = t("RecordModel.member");
  const field = (side: FieldSide, image?: boolean) => (
    <ChangeValue value={recordValueDescriptor(side, typeId, entry.members, formerMember, image)} />
  );
  const identityChips = (side: NonNullable<typeof identities>["before"]) => (
    <ChangeValue
      value={
        side.length
          ? {
              kind: "choices",
              choices: side.map((identity) => ({
                id: identity.id,
                label: identity.value,
                provider: identity.provider,
              })),
            }
          : { kind: "empty" }
      }
    />
  );
  return (
    <AppCard>
      <DetailHeader
        avatar={
          <IdentityAvatar
            badge={<TypeBadge icon={category.icon} label={eventLabel(t, entry.event)} tone={category.tone} />}
            name={[entry.actor.firstName, entry.actor.lastName]}
            size="xl"
            src={entry.actor.avatarUrl}
            system={entry.actor.system}
          />
        }
        records={entry.records}
        subtitle={`${eventLabel(t, entry.event)} · ${intl.formatDescriptiveShortDateTime(entry.at)}`}
        title={actorDisplayName(entry.actor, systemActorLabel)}
        titleSuffix={actorViaLabel(entry.actor)}
      />

      <AppCardBody className="flex flex-col gap-4">
        {confirmation && (
          <ChangeRow label={t("EntityTimeline.confirmation")}>
            <span className="flex items-start gap-2" data-passkey-confirmation="">
              <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success-soft-foreground" />

              {t("EntityTimeline.confirmationDetail", {
                name: actorDisplayName(entry.actor, systemActorLabel),
                time: intl.formatDescriptiveShortDateTime(new Date(confirmation.at)),
              })}
            </span>
          </ChangeRow>
        )}

        {entry.changes.fields.map((change) => {
          const label = change.after?.label ?? change.before?.label ?? "";
          const sides = [change.before, change.after];
          const richText =
            sides.some((side) => side?.valueType === "richText") &&
            sides.every((side) => !side || side.value.state === "value");
          const previous = parseDocument(change.before);
          const current = parseDocument(change.after);
          if (richText && kind === "changed") {
            if (!hasNotesDiff(previous, current)) return null;
            return (
              <ChangeRow key={change.fieldId} label={label}>
                <NotesDiff current={current} previous={previous} />
              </ChangeRow>
            );
          }
          const document = (value: unknown) =>
            value ? (
              <ChangeValue value={{ kind: "richText", markdown: serializeJSONToMarkdown(value as object) }} />
            ) : null;
          return (
            <FieldChangeRow
              key={change.fieldId}
              current={richText ? document(current) : field(change.after, change.image)}
              kind={kind}
              label={label}
              previous={richText ? document(previous) : field(change.before, change.image)}
            />
          );
        })}

        {entry.changes.assignments && (
          <FieldChangeRow
            current={
              <ChangeValue value={membersDescriptor(entry.changes.assignments.after, entry.members, formerMember)} />
            }
            kind={kind}
            label={t("RecordModel.assignedTo")}
            previous={
              <ChangeValue value={membersDescriptor(entry.changes.assignments.before, entry.members, formerMember)} />
            }
          />
        )}

        {identities && (
          <FieldChangeRow
            current={identityChips(identities.after)}
            kind={kind}
            label={t("RecordModel.identityChannels")}
            previous={identityChips(identities.before)}
          />
        )}

        {unlistedLinks > 0 && (
          <p className="text-sm">{t("RecordModel.relationshipChange", { count: unlistedLinks })}</p>
        )}

        {entry.changes.related.map((relation) => (
          <FieldChangeRow
            key={relation.label}
            current={<ChangeValue value={recordsDescriptor(relation.after, entry.lists)} />}
            kind={kind}
            label={relation.label}
            previous={<ChangeValue value={recordsDescriptor(relation.before, entry.lists)} />}
          />
        ))}
      </AppCardBody>
    </AppCard>
  );
}
