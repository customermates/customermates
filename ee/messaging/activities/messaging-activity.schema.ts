import { z } from "zod";

import { MessagingThreadType } from "@/generated/prisma";
import { CalendarEventSchema } from "@/ee/calendar/calendar.schema";
import { ActivityRecordContextSchema } from "@/features/activities/activity-record-refs";

import { MessagingMessageDtoSchema } from "../inbox/inbox.schema";
import { MessagingProviderSchema } from "../messaging.schema";

const CalendarEventDtoSchema = CalendarEventSchema.pick({
  id: true,
  title: true,
  description: true,
  location: true,
  conferenceUrl: true,
  allDay: true,
  status: true,
  startsAt: true,
  endsAt: true,
}).extend({
  provider: MessagingProviderSchema,
  organizer: z.object({ email: z.string(), displayName: z.string().nullable() }).nullable(),
  attendees: z.array(
    z.object({
      email: z.string(),
      displayName: z.string().nullable(),
      responseStatus: z.string().nullable(),
    }),
  ),
});
export type ActivityCalendarEvent = z.infer<typeof CalendarEventDtoSchema>;

const ActivityThreadRefSchema = z.object({
  id: z.uuid(),
  type: z.enum(MessagingThreadType),
  label: z.string(),
});

export type ActivityThreadRef = z.infer<typeof ActivityThreadRefSchema>;

export const MessageActivityEntrySchema = z.object({
  kind: z.literal("message"),
  id: z.string(),
  at: z.date(),
  message: MessagingMessageDtoSchema,
  thread: ActivityThreadRefSchema,
  senderIsMine: z.boolean(),
  records: ActivityRecordContextSchema,
});

export const AccountActivityEntrySchema = z.object({
  kind: z.literal("activity"),
  id: z.string(),
  at: z.date(),
  payload: z.record(z.string(), z.unknown()),
  records: ActivityRecordContextSchema,
});

export const CalendarEventActivityEntrySchema = z.object({
  kind: z.literal("calendar_event"),
  id: z.string(),
  at: z.date(),
  event: CalendarEventDtoSchema,
  records: ActivityRecordContextSchema,
});
