import { z } from "zod";

import { MessagingProvider } from "@/generated/prisma";
import { FilterOperatorKey } from "@/core/base/base-query-builder";
import { FilterFieldKey } from "@/core/types/filter-field-key";
import { TIMELINE_KIND_FILTER_VALUES } from "@/core/types/filter-field-value-kind";

import {
  AccountActivityEntrySchema,
  CalendarEventActivityEntrySchema,
  MessageActivityEntrySchema,
} from "@/ee/messaging/activities/messaging-activity.schema";
import { AuditChangeSchema } from "@/features/event/audit-changes";
import { ActivityRecordContextSchema } from "./activity-record-refs";
import { ACTIVITY_KINDS } from "./activity-kinds";
import { RecordActivityCursorSchema } from "./record-activities.schema";
import { RecordHistoryChangesSchema } from "@/features/records/record-event.schema";
import { CHIP_COLORS } from "@/constants/chip-colors";
import { EventViaSchema } from "@/core/types/event-via";

export const SYSTEM_ACTOR_PROCESSES = ["messaging", "trash", "operator", "other"] as const;
export type SystemActorProcess = (typeof SYSTEM_ACTOR_PROCESSES)[number];

const ActorSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().nullable(),
  email: z.string(),
  system: z
    .enum(SYSTEM_ACTOR_PROCESSES)
    .optional()
    .describe(
      "Set when an automatic process made the change instead of a person: messaging sync, Trash cleanup or another process. operator marks a read of this workspace's data by Customermates staff; the entry's changes carry the stated reason",
    ),
  via: EventViaSchema.optional().describe(
    "Set when the change came through an API key, a connected application such as an AI agent over MCP, a public form or an incoming webhook; names that key, application, form or webhook",
  ),
});

const ActivityMemberSchema = z.object({
  id: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().nullable(),
});
export type ActivityMemberDto = z.infer<typeof ActivityMemberSchema>;

export const NAMED_ACTIVITY_SUBJECT_KINDS = [
  "role",
  "webhook",
  "routine",
  "connected_account",
  "wiki_page",
  "public_link",
  "passkey",
  "record_confirmation",
] as const;

const ActivitySubjectSchema = z.union([
  z.object({ kind: z.literal("user"), member: ActivityMemberSchema }),
  z.object({ kind: z.enum(NAMED_ACTIVITY_SUBJECT_KINDS), id: z.string(), label: z.string() }),
]);
export type ActivitySubjectDto = z.infer<typeof ActivitySubjectSchema>;

const ActivityListAppearanceSchema = z.object({
  icon: z.string(),
  color: z.enum(CHIP_COLORS).nullable(),
});

export const CONFIGURATION_ACTIVITY_EVENTS = [
  "record_model.initialized",
  "record_model.updated",
  "record_grants.updated",
] as const;

export const ActivityEntryDtoSchema = z.union([
  z.object({
    kind: z.literal("record"),
    id: z.string(),
    at: z.date(),
    actor: ActorSchema,
    event: z.enum(["record.created", "record.updated", "record.deleted", "record.restored"]),
    changes: RecordHistoryChangesSchema,
    members: z.array(ActivityMemberSchema),
    lists: z.record(z.uuid(), ActivityListAppearanceSchema),
    records: ActivityRecordContextSchema,
  }),
  z.object({
    kind: z.literal("audit"),
    id: z.string(),
    at: z.date(),
    actor: ActorSchema,
    event: z.string(),
    changes: z.array(AuditChangeSchema),
    subject: ActivitySubjectSchema.nullable(),
    records: ActivityRecordContextSchema,
  }),
  z.object({
    kind: z.literal("configuration"),
    id: z.string(),
    at: z.date(),
    actor: ActorSchema,
    event: z.enum(CONFIGURATION_ACTIVITY_EVENTS),
    changes: z.array(AuditChangeSchema),
    records: ActivityRecordContextSchema,
  }),
  MessageActivityEntrySchema,
  AccountActivityEntrySchema,
  CalendarEventActivityEntrySchema,
]);

export type ActivityEntryDto = z.infer<typeof ActivityEntryDtoSchema>;

export const RecordActivitiesResultSchema = z
  .object({
    items: z.array(ActivityEntryDtoSchema),
    nextCursor: RecordActivityCursorSchema.nullable(),
    availableSources: z.array(z.enum(ACTIVITY_KINDS)),
  })
  .strict();

export type RecordActivitiesResult = z.infer<typeof RecordActivitiesResultSchema>;

const ActivityInOperatorSchema = z.literal(FilterOperatorKey.in).meta({ title: "in" });
const ActivityNotInOperatorSchema = z.literal(FilterOperatorKey.notIn).meta({ title: "notIn" });
export const ACTIVITY_FILTER_VALUE_MAX = 50;
const ActivityIdValuesSchema = z.array(z.uuid()).min(1).max(ACTIVITY_FILTER_VALUE_MAX);

const ACTIVITY_ID_FILTER_FIELDS = [FilterFieldKey.timelineThreadId, FilterFieldKey.connectedAccountId] as const;

export const ActivityFilterSchema = z.union([
  z
    .object({
      field: z.literal(FilterFieldKey.timelineKind),
      operator: z.union([ActivityInOperatorSchema, ActivityNotInOperatorSchema]),
      value: z.array(z.enum(TIMELINE_KIND_FILTER_VALUES)).min(1).max(TIMELINE_KIND_FILTER_VALUES.length),
    })
    .strict(),
  z
    .object({
      field: z.literal(FilterFieldKey.provider),
      operator: ActivityInOperatorSchema,
      value: z.array(z.enum(MessagingProvider)).min(1).max(Object.keys(MessagingProvider).length),
    })
    .strict(),
  z
    .object({
      field: z.enum(ACTIVITY_ID_FILTER_FIELDS),
      operator: z.union([ActivityInOperatorSchema, ActivityNotInOperatorSchema]),
      value: ActivityIdValuesSchema,
    })
    .strict(),
]);
