import { z } from "zod";

import type { McpTool } from "./mcp-tool";

import {
  getCancelHostedBookingInteractor,
  getCancelMeetingInteractor,
  getDeleteBookingLinkInteractor,
  getGetBookingLinkByIdInteractor,
  getGetBookingLinksInteractor,
  getGetFreeSlotsInteractor,
  getGetHostedBookingSlotsInteractor,
  getGetMeetingOptionsInteractor,
  getGetUpcomingBookingsInteractor,
  getGetWorkspaceBrandInteractor,
  getRescheduleHostedBookingInteractor,
  getSaveBookingLinkInteractor,
  getSaveWorkspaceBrandInteractor,
  getScheduleMeetingInteractor,
  getUpdateMeetingInteractor,
} from "@/core/di";
import {
  BOOKING_ASSIGNMENTS,
  BOOKING_IMAGE_SHOWN,
  BOOKING_NAME_SHOWN,
  BookingLinkSchema,
  CancelHostedBookingSchema,
  HostedBookingChangeSchema,
  HostedBookingSlotsSchema,
  RescheduleHostedBookingSchema,
  SaveBookingLinkSchema,
  UpcomingBookingSchema,
} from "@/ee/calendar/booking.schema";
import { WorkspaceBrandSchema } from "@/features/workspace-brand/workspace-brand.schema";
import {
  FreeSlotsSchema,
  MeetingActionListSchema,
  MeetingAttendeeSuggestionSchema,
  MeetingSchema,
  ScheduleMeetingSchema,
  UpdateMeetingSchema,
  WritableCalendarSchema,
} from "@/ee/calendar/meeting.schema";
import { RecordRefSchema } from "@/features/records/record-model.schema";

import { untrustedText } from "./untrusted-record-content";
import { mcpValidationFailure, runInteractor, toonResult, untrustedToonResult } from "./utils";

const SCHEDULE_ACTIONS = ["options", "slots", "create", "update", "cancel"] as const;

const ScheduleMeetingToolSchema = z
  .object({
    action: z
      .enum(SCHEDULE_ACTIONS)
      .describe(
        "options: record; slots: durationMinutes, timeZone, from, days, workingHours, bufferMinutes; create: title, startsAt, durationMinutes, timeZone, calendarId, description, location, attendees, videoLink, sendInvites, records, followUp; update (move, resize or edit an existing event): id, startsAt with durationMinutes or endsAt (timed events), startDate with endDate (all-day events), timeZone, title, description, location, attendees, sendInvites, scope; cancel: id, comment, scope.",
      ),
    record: RecordRefSchema.optional().describe(
      "options only: the record the meeting is for, to get attendee suggestions from its linked People.",
    ),
    id: UpdateMeetingSchema.shape.id.optional(),
    calendarId: ScheduleMeetingSchema.shape.calendarId,
    title: ScheduleMeetingSchema.shape.title.optional(),
    description: ScheduleMeetingSchema.shape.description,
    location: ScheduleMeetingSchema.shape.location,
    startsAt: UpdateMeetingSchema.shape.startsAt,
    durationMinutes: UpdateMeetingSchema.shape.durationMinutes,
    endsAt: UpdateMeetingSchema.shape.endsAt,
    timeZone: UpdateMeetingSchema.shape.timeZone,
    startDate: UpdateMeetingSchema.shape.startDate,
    endDate: UpdateMeetingSchema.shape.endDate,
    attendees: UpdateMeetingSchema.shape.attendees,
    videoLink: ScheduleMeetingSchema.shape.videoLink.optional(),
    sendInvites: UpdateMeetingSchema.shape.sendInvites.optional(),
    scope: UpdateMeetingSchema.shape.scope.describe(
      "update and cancel of a repeating event: occurrence changes or cancels only this occurrence, series every occurrence. Defaults to occurrence for an occurrence id and to series for a series synced without its occurrences.",
    ),
    records: ScheduleMeetingSchema.shape.records.optional(),
    followUp: ScheduleMeetingSchema.shape.followUp,
    from: z.iso.datetime({ offset: true }).optional().describe("slots only: the first instant to consider."),
    days: z.number().int().min(1).max(30).optional().describe("slots only: how many days to search, 14 by default."),
    workingHours: z
      .unknown()
      .optional()
      .describe(
        "slots only: bookable windows per weekday as { monday: [{ start: '09:00', end: '17:00' }], ... }; Monday to Friday 09:00 to 17:00 by default.",
      ),
    bufferMinutes: z.number().int().min(0).max(120).optional().describe("slots only: free time kept around busy time."),
    comment: z.string().max(1000).optional().describe("cancel only: a message to the attendees, shown by Outlook."),
  })
  .strict();

const ScheduleMeetingOutputSchema = z
  .object({
    action: z.enum(SCHEDULE_ACTIONS),
    calendars: z.array(WritableCalendarSchema).optional(),
    attendees: z.array(MeetingAttendeeSuggestionSchema).optional(),
    actionLists: z.array(MeetingActionListSchema).optional(),
    blockedReason: z.enum(["noCalendar", "needsReconnect"]).nullable().optional(),
    timeZone: FreeSlotsSchema.shape.timeZone.optional(),
    slots: FreeSlotsSchema.shape.slots.optional(),
    meeting: MeetingSchema.optional(),
    cancelled: z.object({ id: z.uuid(), status: z.literal("cancelled") }).optional(),
  })
  .strict();

export const scheduleMeetingTool = {
  name: "schedule_meeting",
  title: "Schedule, move and cancel meetings",
  description:
    "Creates, moves and cancels meetings in the caller's own connected Google or Microsoft calendar, and finds free slots from the synced calendars. Needs the inbox plan (Pro and up) and a connected calendar; it is not available when self-hosting. " +
    "options returns the writable calendars, attendee suggestions from a record and its linked People, and the lists that can receive a follow-up Action. " +
    "slots returns free start times within working hours that avoid synced events. create makes the event, links it to the given records so it appears on their activity timeline, and with followUp also creates a record in that list at the meeting start. " +
    "SIDE EFFECT: create, update and cancel change a real calendar, and unless sendInvites is false the provider sends invitations or updates to every attendee. Google follows sendInvites on update; Microsoft sends updates to the attendees either way. " +
    "update moves, resizes or edits an existing event: the id returned by create, or the id of any synced event in the caller's own connected Google or Microsoft calendar, also when it was created outside Customermates. Send startsAt with durationMinutes or endsAt to move a timed event, and startDate with endDate to move an all-day event; an event cannot be switched between timed and all-day. Only the keys sent change. The result is the event as the provider returned it after the change. " +
    "For an occurrence of a repeating event, scope occurrence (the default) changes or cancels only that occurrence and series changes or cancels every occurrence; moving the series shifts every occurrence by the same amount. Changing this and the following occurrences is not offered, because Google cannot do it in one change. " +
    "cancel notifies the attendees and cancels the event permanently for them. Events in calendars that only someone else connected cannot be changed, and a change the provider refuses (for example an event organised by someone else) returns an error and leaves the event as it was.",
  annotations: {
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: true,
    openWorldHint: true,
  },
  inputSchema: ScheduleMeetingToolSchema,
  outputSchema: ScheduleMeetingOutputSchema,
  execute: (input: unknown) => {
    const parsed = ScheduleMeetingToolSchema.safeParse(input);
    if (!parsed.success) return mcpValidationFailure(parsed.error);
    const { action, record, comment, from, days, workingHours, bufferMinutes, ...fields } = parsed.data;

    if (action === "options") {
      return runInteractor(getGetMeetingOptionsInteractor().invoke({ ...(record ? { record } : {}) }), (data) =>
        toonResult({ action, ...data }),
      );
    }
    if (action === "slots") {
      return runInteractor(
        getGetFreeSlotsInteractor().invoke({
          durationMinutes: fields.durationMinutes,
          timeZone: fields.timeZone,
          from,
          days,
          workingHours,
          bufferMinutes,
        } as never),
        (data) => toonResult({ action, ...data }),
      );
    }
    if (action === "create") {
      return runInteractor(getScheduleMeetingInteractor().invoke(fields as never), (meeting) =>
        toonResult({ action, meeting }),
      );
    }
    if (action === "update") {
      return runInteractor(getUpdateMeetingInteractor().invoke(updateFields(fields) as never), (meeting) =>
        toonResult({ action, meeting }),
      );
    }

    return runInteractor(
      getCancelMeetingInteractor().invoke({
        id: fields.id,
        comment,
        ...(fields.scope ? { scope: fields.scope } : {}),
      } as never),
      (cancelled) => toonResult({ action, cancelled }),
    );
  },
} satisfies McpTool;

function updateFields(fields: Record<string, unknown>) {
  return Object.fromEntries(
    [
      "id",
      "title",
      "description",
      "location",
      "startsAt",
      "durationMinutes",
      "endsAt",
      "timeZone",
      "startDate",
      "endDate",
      "attendees",
      "sendInvites",
      "scope",
    ]
      .filter((key) => fields[key] !== undefined)
      .map((key) => [key, fields[key]]),
  );
}

const BOOKING_ACTIONS = [
  "list",
  "get",
  "save",
  "delete",
  "upcoming",
  "slots",
  "cancel_booking",
  "reschedule_booking",
  "brand",
  "save_brand",
] as const;

const ManageBookingLinksToolSchema = z
  .object({
    action: z
      .enum(BOOKING_ACTIONS)
      .describe(
        "list returns the caller's booking links; get: id; save: id, calendarId, title, description, durationMinutes, bufferMinutes, minNoticeMinutes, horizonDays, timeZone, workingHours, withVideo, personTypeId, personRelationshipId, recordTypeId, startFieldId, questions, successMessage, enabled, assignment, inviteeChanges, hostUserIds, nameShown, customName, imageShown, image, showDuration, showVideo, accentColor, bookableFrom, bookableUntil, blockedDates, excludedCalendarIds; delete: id; upcoming returns the upcoming bookings; slots: bookingId, from, days; cancel_booking: bookingId, reason; reschedule_booking: bookingId, startsAt; brand returns the workspace logo and accent colour; save_brand: accentColor, logo.",
      ),
    id: SaveBookingLinkSchema.shape.id.describe(
      "get, delete and save: the booking link; omit it on save to create a new link.",
    ),
    bookingId: z
      .uuid()
      .optional()
      .describe("slots, cancel_booking and reschedule_booking: a booking from the upcoming action."),
    reason: CancelHostedBookingSchema.shape.reason
      .optional()
      .describe("cancel_booking only: shown to the visitor in the cancellation email; empty sends none."),
    startsAt: RescheduleHostedBookingSchema.shape.startsAt
      .optional()
      .describe("reschedule_booking only: the new start, one of the times the slots action returns."),
    from: z.iso.datetime({ offset: true }).optional().describe("slots only: the first instant to consider."),
    days: z.number().int().min(1).max(31).optional().describe("slots only: how many days to search, 14 by default."),
    nameShown: z.enum(BOOKING_NAME_SHOWN).optional(),
    customName: z.string().nullable().optional(),
    imageShown: z.enum(BOOKING_IMAGE_SHOWN).optional(),
    image: z
      .string()
      .nullable()
      .optional()
      .describe(
        "save only: the page image as base64, PNG, JPEG or WebP, at most 512 KB; set imageShown to uploaded to show it. Null removes it.",
      ),
    showDuration: z.boolean().optional(),
    showVideo: z.boolean().optional(),
    accentColor: z
      .string()
      .nullable()
      .optional()
      .describe(
        "save: the page's own colour as #rrggbb, null for the workspace colour; save_brand: the workspace accent colour, null removes it.",
      ),
    bookableFrom: z.string().nullable().optional(),
    bookableUntil: z.string().nullable().optional(),
    blockedDates: z.array(z.string()).optional(),
    excludedCalendarIds: z.array(z.uuid()).optional(),
    logo: z
      .string()
      .nullable()
      .optional()
      .describe(
        "save_brand only: the workspace logo as base64, PNG, JPEG or WebP, at most 512 KB. Null removes it. It shows on booking pages, public forms and their emails.",
      ),
    calendarId: z.uuid().optional(),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
    durationMinutes: z.number().int().optional(),
    bufferMinutes: z.number().int().optional(),
    minNoticeMinutes: z.number().int().optional(),
    horizonDays: z.number().int().optional(),
    timeZone: z.string().optional(),
    workingHours: z.unknown().optional(),
    withVideo: z.boolean().optional(),
    personTypeId: z.uuid().nullable().optional(),
    personRelationshipId: z.uuid().nullable().optional(),
    recordTypeId: z.uuid().nullable().optional(),
    startFieldId: z.uuid().nullable().optional(),
    questions: z.array(z.unknown()).optional(),
    successMessage: z.string().nullable().optional(),
    enabled: z.boolean().optional(),
    assignment: z.enum(BOOKING_ASSIGNMENTS).optional(),
    inviteeChanges: z.boolean().optional(),
    hostUserIds: z.array(z.uuid()).optional(),
  })
  .strict();

const ManageBookingLinksOutputSchema = z
  .object({
    action: z.enum(BOOKING_ACTIONS),
    items: z.array(BookingLinkSchema).optional(),
    bookingLink: BookingLinkSchema.optional(),
    deleted: z.object({ id: z.uuid(), deleted: z.literal(true) }).optional(),
    bookings: z.array(UpcomingBookingSchema).optional(),
    timeZone: HostedBookingSlotsSchema.shape.timeZone.optional(),
    slots: HostedBookingSlotsSchema.shape.slots.optional(),
    nextFrom: HostedBookingSlotsSchema.shape.nextFrom.optional(),
    change: HostedBookingChangeSchema.optional(),
    brand: WorkspaceBrandSchema.optional(),
    untrustedTextHandling: z.string().optional(),
  })
  .strict();

const BOOKING_LINK_KEYS = [
  "calendarId",
  "title",
  "description",
  "durationMinutes",
  "bufferMinutes",
  "minNoticeMinutes",
  "horizonDays",
  "timeZone",
  "workingHours",
  "withVideo",
  "personTypeId",
  "personRelationshipId",
  "recordTypeId",
  "startFieldId",
  "questions",
  "successMessage",
  "enabled",
  "assignment",
  "inviteeChanges",
  "hostUserIds",
  "nameShown",
  "customName",
  "imageShown",
  "image",
  "showDuration",
  "showVideo",
  "accentColor",
  "bookableFrom",
  "bookableUntil",
  "blockedDates",
  "excludedCalendarIds",
] as const;

function sent(fields: Record<string, unknown>, keys: readonly string[]) {
  return Object.fromEntries(keys.filter((key) => fields[key] !== undefined).map((key) => [key, fields[key]]));
}

function missing(action: string, key: string) {
  return mcpValidationFailure(
    new z.ZodError([{ code: "custom", message: `${action} needs ${key}`, path: [key], input: undefined }]),
  );
}

export const manageBookingLinksTool = {
  name: "manage_booking_links",
  title: "Manage public booking pages",
  description:
    "Lists, creates, changes and deletes the caller's public booking pages, a link where anyone can book a meeting in the caller's connected calendar without an account. Needs the inbox plan (Pro and up) and a connected calendar; it is not available when self-hosting. " +
    "A booking link carries the meeting duration, a buffer, minimum notice, how many days ahead slots are offered, working hours in a time zone, an optional video link and the visitor questions. " +
    "Each question is a field of recordTypeId, the list that receives one record per booking; personTypeId names the list whose record is found or created for the visitor, one per email, and personRelationshipId the relationship of the booking list that links each booking record to that person (null links nothing). " +
    "calendarId is the id of one of the caller's writable calendars; personTypeId, personRelationshipId, recordTypeId and startFieldId are the stable ids of lists, relationships and fields of the record model. save with an id changes only the keys sent, and questions and workingHours replace the whole value. " +
    "The page shows free slots from the synced calendars and creates the calendar event, the Person and the record when someone books; every booking also emits the form.submitted event, so rules can react. " +
    "assignment roundRobin with hostUserIds (administrators only, members with a connected calendar) shares a page: a time is offered when any host is free and the free host with the fewest upcoming bookings gets the meeting. With inviteeChanges the visitor can cancel or move the booking through a private link in the invitation; a cancelled or moved booking emits the booking.changed event. " +
    "Appearance: nameShown, customName, imageShown (with image for an uploaded picture), showDuration, showVideo and accentColor decide what the page, its confirmation, its manage page and the confirmation, reminder, reschedule and cancellation emails show. " +
    "Availability: bookableFrom and bookableUntil (dates in the page's time zone), blockedDates and excludedCalendarIds; conflictCalendars on each link lists every synced calendar of its hosts and whether it is checked. All calendars are checked unless excluded, also on roundRobin pages, where each host's own calendars are listed separately. Right before a booking or a move is committed the hosts' Google or Microsoft calendar is also read live; when the provider cannot be reached the synced calendar decides. " +
    "enabled false pauses a page. delete permanently removes the link and its booking history; meetings already booked stay in the calendar. " +
    "upcoming lists the upcoming bookings of the caller's pages (an administrator sees the whole workspace); slots returns free times to move one booking to, reschedule_booking moves it and cancel_booking cancels it, and both email the visitor. " +
    "brand returns the workspace logo and accent colour, and save_brand changes them (administrators); booking pages and public forms show them.",
  annotations: {
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  inputSchema: ManageBookingLinksToolSchema,
  outputSchema: ManageBookingLinksOutputSchema,
  execute: (input: unknown) => {
    const parsed = ManageBookingLinksToolSchema.safeParse(input);
    if (!parsed.success) return mcpValidationFailure(parsed.error);
    const { action, id, bookingId, reason, startsAt, from, days, logo, ...fields } = parsed.data;

    if (action === "list") {
      return runInteractor(getGetBookingLinksInteractor().invoke(), (data) =>
        toonResult({ action, items: data.items }),
      );
    }
    if (action === "upcoming") {
      return runInteractor(getGetUpcomingBookingsInteractor().invoke(), (data) =>
        untrustedToonResult({
          action,
          bookings: data.items.map((booking) => ({ ...booking, inviteeName: untrustedText(booking.inviteeName) })),
        }),
      );
    }
    if (action === "brand")
      return runInteractor(getGetWorkspaceBrandInteractor().invoke(), (brand) => toonResult({ action, brand }));

    if (action === "save_brand") {
      return runInteractor(
        getSaveWorkspaceBrandInteractor().invoke({
          ...(fields.accentColor !== undefined ? { accentColor: fields.accentColor } : {}),
          ...(logo !== undefined ? { logo } : {}),
        } as never),
        (brand) => toonResult({ action, brand }),
      );
    }
    if (action === "slots" || action === "cancel_booking" || action === "reschedule_booking") {
      if (!bookingId) return missing(action, "bookingId");
      if (action === "slots") {
        return runInteractor(
          getGetHostedBookingSlotsInteractor().invoke({
            id: bookingId,
            ...(from ? { from } : {}),
            ...(days ? { days } : {}),
          } as never),
          (data) => toonResult({ action, ...data }),
        );
      }
      if (action === "cancel_booking") {
        return runInteractor(
          getCancelHostedBookingInteractor().invoke({ id: bookingId, reason: reason ?? "" }),
          (change) => toonResult({ action, change }),
        );
      }
      if (!startsAt) return missing(action, "startsAt");
      return runInteractor(getRescheduleHostedBookingInteractor().invoke({ id: bookingId, startsAt }), (change) =>
        toonResult({ action, change }),
      );
    }
    if (action === "get") {
      return runInteractor(getGetBookingLinkByIdInteractor().invoke({ id: id as string }), (bookingLink) =>
        toonResult({ action, bookingLink }),
      );
    }
    if (action === "delete") {
      return runInteractor(getDeleteBookingLinkInteractor().invoke({ id: id as string }), (deleted) =>
        toonResult({ action, deleted }),
      );
    }

    return runInteractor(
      getSaveBookingLinkInteractor().invoke({ ...(id ? { id } : {}), ...sent(fields, BOOKING_LINK_KEYS) } as never),
      (bookingLink) => toonResult({ action, bookingLink }),
    );
  },
} satisfies McpTool;
