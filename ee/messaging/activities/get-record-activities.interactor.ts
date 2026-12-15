import type { RecordActivitiesRepo } from "./record-activities.repo";
import type { RecordActivitiesInput, RecordActivitiesResult } from "./record-activities.schema";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordIdentityReader } from "@/features/records/record-identity-reader";
import type { RecordHistoryChanges, RecordHistoryReader } from "@/features/records/record-history-reader";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import type { Validated } from "@/core/validation/validation.utils";
import type {
  ActivityEntryDto,
  ActivityKind,
  ActivityRecordRefDto,
  ActivityRecordContextDto,
} from "./activities.schema";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { TrashedRecordAccess } from "@/features/trash/trashed-record-access";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { failAuthorization, failNotFound, unwoundFailure } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { RecordActivitiesInputSchema, RecordActivitiesResultSchema } from "./record-activities.schema";
import { RecordEventPayloadSchema } from "@/features/records/record-event.schema";
import { recordKey } from "@/features/records/record-calculation.service";
import { hydrateMessageRecordIdentities } from "../record-message-identities";
import { toMessagingMessageDto } from "../inbox/inbox.schema";
import { ACTIVITY_RELATED_RECORD_LIMIT } from "./activity-record-refs";
import { activitySubject, isSystemActivityAuditEvent, systemActivityChanges } from "./system-audit-events";
import { configurationActivity } from "./configuration-activity";
import { linkChanges } from "./link-changes";
import { CHANGE_ACTIVITY_KINDS } from "./activities.schema";

const sameRef = (left: RecordRef, right: RecordRef) => left.typeId === right.typeId && left.recordId === right.recordId;

@AllowInDemoMode
@TenantInteractor()
export class GetRecordActivitiesInteractor extends AuthenticatedInteractor<
  RecordActivitiesInput,
  RecordActivitiesResult
> {
  constructor(
    private activities: RecordActivitiesRepo,
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
    private identities: RecordIdentityReader,
    private history: RecordHistoryReader,
    private entitlements: Pick<EntitlementService, "require">,
    private trash: Pick<TrashedRecordAccess, "find">,
  ) {
    super();
  }

  @Validate(RecordActivitiesInputSchema)
  async invoke(input: RecordActivitiesInput): Validated<RecordActivitiesResult> {
    return this.read(input);
  }

  read(input: RecordActivitiesInput, options: { includeTrashed?: boolean } = {}): Validated<RecordActivitiesResult> {
    return runInTransaction(
      async () => {
        const [model, policy] = await Promise.all([this.records.getModel(), this.policy.load()]);
        if (!policy.actor) return failAuthorization(CustomErrorCode.permissionDenied);
        const recordFilters = (input.filters ?? []).filter((filter) => filter.kind === "record");
        const typeIds = [...input.scope.typeIds, ...recordFilters.map((filter) => filter.typeId)];
        if (
          typeIds.some(
            (typeId) =>
              !model.types.some((type) => type.id === typeId && !type.archived) || !policy.canReadType(typeId),
          )
        )
          return failNotFound(CustomErrorCode.recordTypeNotFound);
        const trashed: RecordRef[] = [];
        for (const ref of [
          ...input.scope.records,
          ...recordFilters.flatMap((filter) =>
            filter.recordIds.map((recordId) => ({
              typeId: filter.typeId,
              recordId,
            })),
          ),
        ]) {
          const row = await this.records.getRecordCompanyWide(ref);
          if (!row && options.includeTrashed && input.scope.records.some((scoped) => sameRef(scoped, ref))) {
            const visible = await this.trash.find(ref);
            if (visible && (await policy.canRead(visible.record))) {
              trashed.push(ref);
              continue;
            }
          }
          if (
            row
              ? !(await policy.canRead(row))
              : !(
                  model.types.some((type) => type.id === ref.typeId && !type.archived) &&
                  policy.allowed(ref.typeId, "readAll") &&
                  (await this.activities.hasHistoryCompanyWide(ref))
                )
          )
            return failNotFound(CustomErrorCode.recordNotFound);
        }
        const availableSources: ActivityKind[] = [];
        if (policy.allowedSystem("activityLog", "readAll")) {
          availableSources.push(
            ...CHANGE_ACTIVITY_KINDS.filter(
              (kind) => kind !== "configuration" || policy.canManageSchema || policy.canManageRoles,
            ),
          );
        }
        if (policy.canReadSystem("inboxMessages") && !(await this.entitlements.require("messaging")))
          availableSources.push("message", "activity", "calendar_event");
        const access = policy.access(model.types.map((type) => type.id));
        const index = await this.activities.index(input, model, access, availableSources, trashed);
        const page = index.slice(0, input.limit);
        const ids = (kind: string) => page.filter((row) => row.kind === kind).map((row) => row.id);
        const [events, operatorReads, messages, activities, calendar, eventRefs, configurations] = await Promise.all([
          this.activities.eventsCompanyWide([...ids("record"), ...ids("audit")]),
          this.activities.operatorReadsCompanyWide(ids("audit")),
          this.activities.messagesCompanyWide(ids("message")),
          this.activities.activitiesCompanyWide(ids("activity")),
          this.activities.calendarEventsCompanyWide(ids("calendar_event")),
          this.activities.relatedRecords(page, input, model, access, trashed),
          this.activities.configurationsCompanyWide(ids("configuration")),
        ]);
        await hydrateMessageRecordIdentities(
          messages.map((entry) => entry.message),
          this.identities,
        );
        const identifierMatches = await this.identities.resolve([
          ...activities.flatMap((activity) =>
            activity.identifier ? [{ provider: activity.provider, value: activity.identifier }] : [],
          ),
          ...calendar.flatMap((event) =>
            event.attendeeEmails.map((value) => ({
              provider: event.event.provider,
              value,
            })),
          ),
        ]);
        const matches = new Map(
          identifierMatches.map((match) => [
            JSON.stringify([match.provider, match.value]),
            match.records.map((record) => record.ref),
          ]),
        );
        const references = new Map<string, RecordRef[]>();
        const add = (kind: string, id: string, refs: RecordRef[]) =>
          references.set(`${kind}:${id}`, [...(references.get(`${kind}:${id}`) ?? []), ...refs]);
        for (const event of eventRefs) add(event.kind, event.id, [event.ref]);
        for (const { message } of messages) {
          add(
            "message",
            message.id,
            [message.sender, ...message.recipients.to, ...message.recipients.cc, ...message.recipients.bcc].flatMap(
              (attendee) => attendee.records.map((record) => record.ref),
            ),
          );
        }
        for (const activity of activities) {
          const ref = matches.get(JSON.stringify([activity.provider, activity.identifier]));
          if (ref) add("activity", activity.id, ref);
        }
        for (const event of calendar) {
          add(
            "calendar_event",
            event.id,
            event.attendeeEmails.flatMap((email) => {
              const ref = matches.get(JSON.stringify([event.event.provider, email]));
              return ref ?? [];
            }),
          );
        }
        const recordChanges = [];
        for (const event of events.filter((event) => event.subjectKind === "record")) {
          const parsed = RecordEventPayloadSchema.safeParse(event.payload);
          if (!parsed.success) continue;
          const changes = await this.history.redact(parsed.data, model, policy, "history", trashed);
          if (
            !changes ||
            !["record.created", "record.updated", "record.deleted", "record.restored"].includes(event.kind)
          )
            continue;
          if (
            event.kind === "record.updated" &&
            !changes.fields.length &&
            !changes.links.length &&
            !changes.assignments &&
            !changes.identities
          )
            continue;
          recordChanges.push({ event, changes });
        }
        const linkedRefs = recordChanges.flatMap(({ changes }) =>
          changes.links.flatMap((link) => [link.source, link.target]),
        );
        const allRefs = [
          ...new Map([...[...references.values()].flat(), ...linkedRefs].map((ref) => [recordKey(ref), ref])).values(),
        ];
        const labels = new Map<string, ActivityRecordRefDto>();
        for (let offset = 0; offset < allRefs.length; offset += 100) {
          for (const row of await this.records.searchRecords(
            { refs: allRefs.slice(offset, offset + 100) },
            model,
            access,
          )) {
            const type = model.types.find((type) => type.id === row.typeId);
            labels.set(recordKey(row), {
              ref: { typeId: row.typeId, recordId: row.recordId },
              label: row.state === "value" && row.title ? row.title : (type?.label ?? ""),
              avatarUrl: row.pictureUrl,
              icon: type?.icon ?? "list",
            });
          }
        }
        for (const { changes } of recordChanges)
          changes.related = linkChanges(changes, model, (ref) => labels.get(recordKey(ref))?.label);
        const context = (kind: string, id: string): ActivityRecordContextDto => {
          const refs = [
            ...new Map(
              (references.get(`${kind}:${id}`) ?? []).map((ref) => [recordKey(ref), labels.get(recordKey(ref))]),
            ).values(),
          ].filter((ref): ref is ActivityRecordRefDto => Boolean(ref));
          return {
            primary: refs[0] ?? null,
            related: refs.slice(1, ACTIVITY_RELATED_RECORD_LIMIT + 1),
            relatedOverflow: Math.max(0, refs.length - ACTIVITY_RELATED_RECORD_LIMIT - 1),
          };
        };
        const entries = new Map<string, ActivityEntryDto>();
        const auditEvents = events.filter((event) => isSystemActivityAuditEvent(event.kind));
        for (const revision of configurations.revisions) {
          entries.set(`configuration:${revision.revision}`, {
            kind: "configuration",
            id: String(revision.revision),
            at: revision.createdAt,
            actor: revision.actor,
            ...configurationActivity(revision.change, revision.models, configurations.roleNames),
            records: context("configuration", String(revision.revision)),
          });
        }
        const memberIds = (changes: NonNullable<RecordHistoryChanges>) => [
          ...(changes.assignments ? [...changes.assignments.before, ...changes.assignments.after] : []),
          ...changes.fields.flatMap((field) =>
            [field.before, field.after].flatMap((side) =>
              side?.value.state === "value" && side.value.value.kind === "member" ? [side.value.value.value] : [],
            ),
          ),
        ];
        const members = await this.activities.membersCompanyWide([
          ...new Set([
            ...recordChanges.flatMap(({ changes }) => memberIds(changes)),
            ...auditEvents.flatMap((event) => (event.subjectKind === "user" ? [event.subjectId] : [])),
          ]),
        ]);
        for (const event of auditEvents) {
          entries.set(`audit:${event.id}`, {
            kind: "audit",
            id: event.id,
            at: event.createdAt,
            actor: event.actor,
            event: event.kind,
            changes: systemActivityChanges(event.kind, event.payload, policy.isAdmin),
            subject: activitySubject(event, members),
            records: context("audit", event.id),
          });
        }
        for (const read of operatorReads) {
          entries.set(`audit:${read.id}`, {
            kind: "audit",
            id: read.id,
            at: read.createdAt,
            actor: read.actor,
            event: read.action,
            changes: read.reason ? [{ field: "reason", snapshot: true, current: read.reason }] : [],
            subject: null,
            records: context("audit", read.id),
          });
        }
        for (const { event, changes } of recordChanges) {
          const referenced = new Set(memberIds(changes));
          const linkedTypes = new Set(
            changes.related.flatMap((relation) =>
              [...relation.before, ...relation.after].map((record) => record.ref.typeId),
            ),
          );
          entries.set(`record:${event.id}`, {
            kind: "record",
            id: event.id,
            at: event.createdAt,
            actor: event.actor,
            event: event.kind as "record.created" | "record.updated" | "record.deleted" | "record.restored",
            changes,
            members: members.filter((member) => referenced.has(member.id)),
            lists: Object.fromEntries(
              model.types
                .filter((type) => linkedTypes.has(type.id))
                .map((type) => [type.id, { icon: type.icon, color: type.color ?? null }]),
            ),
            records: context("record", event.id),
          });
        }
        for (const { message, thread, senderIsMine } of messages) {
          entries.set(`message:${message.id}`, {
            kind: "message",
            id: message.id,
            at: message.sentAt,
            message: toMessagingMessageDto(message),
            thread,
            senderIsMine,
            records: context("message", message.id),
          });
        }
        for (const entry of activities) {
          entries.set(`activity:${entry.id}`, {
            kind: "activity",
            id: entry.id,
            at: entry.at,
            payload: entry.payload,
            records: context("activity", entry.id),
          });
        }
        for (const entry of calendar) {
          entries.set(`calendar_event:${entry.id}`, {
            kind: "calendar_event",
            id: entry.id,
            at: entry.at,
            event: entry.event,
            records: context("calendar_event", entry.id),
          });
        }
        const last = page.at(-1);
        return {
          ok: true as const,
          data: RecordActivitiesResultSchema.parse({
            items: page.flatMap((entry) => {
              const item = entries.get(`${entry.kind}:${entry.id}`);
              return item ? [item] : [];
            }),
            nextCursor: index.length > input.limit && last ? { at: last.at, kind: last.kind, id: last.id } : null,
            availableSources,
          }),
        };
      },
      { readOnly: true },
    ).catch(unwoundFailure);
  }
}
