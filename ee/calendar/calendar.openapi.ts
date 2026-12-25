import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import { CommonApiResponses, NotFoundApiResponse } from "@/core/api/structured-interactor-handler";
import { GetQueryParamsApiSchema, GetResultSchema } from "@/core/base/base-get.schema";

import { CalendarDtoSchema, CalendarEventDtoSchema } from "./calendar.schema";

export const getCalendarsOperation: ZodOpenApiOperationObject = {
  operationId: "getCalendars",
  summary: "Get calendars",
  description:
    "Retrieves the calendars of connected accounts visible to the caller (own accounts plus shared ones), with optional filtering (connectedAccountId), search, sorting, and pagination. Calendar ids match the entityId of the messaging.calendar.changed webhook event.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: GetQueryParamsApiSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The calendars were retrieved successfully.",
      content: {
        "application/json": {
          schema: GetResultSchema.extend({
            items: z.array(CalendarDtoSchema),
          }),
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const getCalendarByIdOperation: ZodOpenApiOperationObject = {
  operationId: "getCalendarById",
  summary: "Get a calendar by ID",
  description:
    "Fetches one calendar of a connected account visible to the caller. An id that is unknown, belongs to another workspace or to a calendar the caller cannot see answers 404 not_found with customCode calendarNotFound. The id matches the entityId of the messaging.calendar.changed webhook event.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: { path: z.object({ id: z.uuid() }) },
  responses: {
    "200": {
      description: "The calendar was retrieved successfully.",
      content: {
        "application/json": {
          schema: CalendarDtoSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const getCalendarEventsOperation: ZodOpenApiOperationObject = {
  operationId: "getCalendarEvents",
  summary: "Get calendar events",
  description:
    "Retrieves calendar events visible to the caller, ordered by start time, with optional filtering (calendarId, connectedAccountId, startsAt date range), sorting, and pagination. Event ids match the entityId of the messaging.calendar.event.changed webhook event.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: GetQueryParamsApiSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The calendar events were retrieved successfully.",
      content: {
        "application/json": {
          schema: GetResultSchema.extend({
            items: z.array(CalendarEventDtoSchema),
          }),
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};

export const getCalendarEventByIdOperation: ZodOpenApiOperationObject = {
  operationId: "getCalendarEventById",
  summary: "Get a calendar event by ID",
  description:
    "Fetches one calendar event visible to the caller, including organizer and attendees. An id that is unknown, belongs to another workspace or to an event the caller cannot see answers 404 not_found with customCode calendarEventNotFound. The id matches the entityId of the messaging.calendar.event.changed webhook event.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestParams: { path: z.object({ id: z.uuid() }) },
  responses: {
    "200": {
      description: "The calendar event was retrieved successfully.",
      content: {
        "application/json": {
          schema: CalendarEventDtoSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
  },
};
