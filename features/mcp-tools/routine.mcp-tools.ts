import { z } from "zod";

import {
  getDeleteRoutineInteractor,
  getGetRoutineRunsInteractor,
  getGetRoutinesApiInteractor,
  getPauseRoutineInteractor,
  getRunRoutineNowInteractor,
  getUpsertRoutineInteractor,
  getUserService,
} from "@/core/di";
import { MIN_ROUTINE_INTERVAL_MINUTES } from "@/ee/routines/routine-schedule";
import {
  ROUTINE_NAME_MAX_CHARS,
  ROUTINE_PROMPT_MAX_CHARS,
  RoutineTriggerEventSchema,
  RoutineRecordTriggerSchema,
} from "@/ee/routines/routine.schema";
import { RecordTriggerSourceSchema } from "@/features/records/record-event-subscription.schema";
import { tenantStorage } from "@/core/decorators/tenant-context";
import { resolveActiveTenantUser } from "@/core/decorators/resolve-tenant-user";
import { FilterFieldKey } from "@/core/types/filter-field-key";
import { FilterOperatorKey } from "@/core/base/base-query-builder";
import { memberName } from "@/core/utils/member-name";

import {
  fetchMcpPage,
  MCP_PAGE_SIZE_DESCRIPTION,
  mcpPage,
  mcpPageSize,
  mcpValidationFailure,
  runInteractor,
  toonResult,
} from "./utils";

const ManageRoutinesSchema = z.object({
  action: z
    .enum(["list", "runs", "create", "update", "pause", "run_now", "delete"])
    .describe(
      "list = compact routine summaries by default (optional page, pageSize, searchTerm, owner, includePrompts); runs = one routine's run history (id, optional cursor); create = name, prompt, triggerKind, enabled, plus cronExpression and timezone for a schedule or triggerEvents for an event (record events also need recordTrigger or recordSources; optional debounceSeconds); update = id plus the fields to change; pause, run_now and delete = id.",
    ),
  id: z.uuid().optional().describe("Routine id. Required for update, pause, run_now and delete."),
  cursor: z
    .string()
    .max(500)
    .nullable()
    .optional()
    .describe("runs only. Page cursor returned by a previous runs request."),
  page: mcpPage(),
  pageSize: mcpPageSize(25, `list only. ${MCP_PAGE_SIZE_DESCRIPTION} Default 25.`),
  searchTerm: z.string().optional().describe("list only. Free-text match against the routine name."),
  owner: z.enum(["all", "mine"]).default("all").describe("list only. mine returns routines owned by the caller."),
  includePrompts: z
    .boolean()
    .default(false)
    .describe("list only. Include the full routine configurations and prompts; false returns compact summaries."),
  name: z.string().min(1).max(ROUTINE_NAME_MAX_CHARS).optional().describe("Required on create."),
  prompt: z
    .string()
    .min(1)
    .max(ROUTINE_PROMPT_MAX_CHARS)
    .optional()
    .describe("The instructions the assistant receives on every run. Required on create."),
  enabled: z
    .boolean()
    .optional()
    .describe("Omitting this on create saves a draft that does not run; pass enabled true to switch it on."),
  triggerKind: z.enum(["schedule", "event"]).optional().describe("Required on create."),
  cronExpression: z
    .string()
    .min(1)
    .max(120)
    .nullable()
    .optional()
    .describe(`Five-field cron. Runs may be no closer together than ${MIN_ROUTINE_INTERVAL_MINUTES} minutes.`),
  timezone: z.string().min(1).max(64).nullable().optional().describe("IANA zone the cron is read in."),
  triggerEvents: z
    .array(RoutineTriggerEventSchema)
    .optional()
    .describe("Events an event routine reacts to. Required for triggerKind event."),
  recordTrigger: RoutineRecordTriggerSchema.nullable()
    .optional()
    .describe(
      "For record.created/updated/deleted from one list: a query with stable typeId, filters and relationships, plus watched field IDs (changedFieldIds). The query filters decide which records fire the routine. Deletion filters match before removal; creation and update filters match the resulting state and are rechecked at admission. Current owner access is rechecked. recordSources watches several lists.",
    ),
  recordSources: z
    .array(RecordTriggerSourceSchema)
    .min(1)
    .max(50)
    .nullable()
    .optional()
    .describe(
      "For record events from several lists, or with different filters per event: each source has its own query (typeId, filters, relationships), changedFieldIds and the record events it handles. Every record event in triggerEvents needs a source. Replaces recordTrigger; null clears it.",
    ),
  expectedSchemaRevision: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe(
      "Required when supplying recordTrigger: the current schema revision of the record model, as returned by type discovery.",
    ),
  debounceSeconds: z.number().int().min(0).max(86_400).optional(),
});

const ManageRoutinesOutputSchema = z
  .looseObject({
    items: z.array(z.looseObject({ id: z.string() })).optional(),
    total: z.number().optional(),
    page: z.number().optional(),
    pageSize: z.number().optional(),
    id: z.string().optional(),
    name: z.string().optional(),
    enabled: z.boolean().optional(),
    nextCursor: z.string().nullable().optional(),
    deleted: z.literal(true).optional(),
    started: z.boolean().optional(),
  })
  .describe(
    "list returns items, total, page and pageSize; each item is a compact id, name, owner, trigger and enabled summary unless includePrompts is true. owner: mine limits the list to the caller. runs returns items with status, triggerKind and error block reason, plus nextCursor; create, update and pause return the routine's id, name and enabled (false after pause); run_now returns started on success or a specific failure before queuing; delete returns deleted and id.",
  );

const IdSchema = z.object({ id: z.uuid() });

export const manageRoutinesTool = {
  name: "manage_routines",
  title: "Manage routines",
  description:
    "Reads, creates, changes and removes routines: saved instructions the assistant runs on a schedule or when a CRM event fires. " +
    "A routine runs on Mate. " +
    "action list returns compact summaries (id, name, owner, trigger, enabled) by default; includePrompts: true returns full configurations including prompts. owner: 'mine' limits results to routines the caller owns; page, pageSize and searchTerm paginate and search. " +
    "action runs returns one routine's run history newest first, paginated by cursor, each with its status, summary, triggerKind and error block reason. " +
    "action create needs name, prompt and triggerKind, plus cronExpression for a schedule, or triggerEvents for an event. Record events (record.created, record.updated, record.deleted) also need recordTrigger for one list or recordSources for several lists; the query filters decide which records fire the routine, and record events can be combined with messaging events in one routine. " +
    "Omitting enabled on create saves a draft that does not run; pass enabled true to switch it on, and only when the user asked for a running routine. " +
    "action update changes only the fields supplied, but a change of triggerKind must arrive with that kind's schedule or events or validation fails. " +
    "action pause disables a routine and settles its queued runs to skipped; re-enabling restores the schedule but not those runs. Only an active system administrator may pause. " +
    "action run_now starts a scheduled routine immediately. Manual test runs still have triggerKind schedule. It refuses an event routine, another owner's routine, a disabled routine, paused AI work, an inactive owner or exhausted credits before queuing and reports the reason. " +
    "action delete moves the routine to Trash, where it stops running; the returned trashBatchId identifies the Trash batch it can be restored from, and only deleting it permanently removes its history. " +
    "A routine whose owner has been deactivated cannot be enabled, and creating one may be refused when the owner has used their plan's per-user routine allowance.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  inputSchema: ManageRoutinesSchema,
  outputSchema: ManageRoutinesOutputSchema,
  execute: async (params: z.infer<typeof ManageRoutinesSchema>) => {
    if (params.action === "list") {
      const ownerUserId =
        params.owner === "mine"
          ? (
              tenantStorage.getStore()?.user ??
              (await resolveActiveTenantUser(() => getUserService().getActiveUserOrThrow()))
            ).id
          : null;
      return runInteractor(
        fetchMcpPage({ page: params.page, pageSize: params.pageSize }, ({ page, pageSize }) =>
          getGetRoutinesApiInteractor().invoke({
            page,
            pageSize,
            searchTerm: params.searchTerm,
            ...(ownerUserId
              ? {
                  filters: [
                    {
                      field: FilterFieldKey.ownerUserId,
                      operator: FilterOperatorKey.equals,
                      value: ownerUserId,
                    },
                  ],
                }
              : {}),
          }),
        ),
        (data) =>
          toonResult({
            total: data.pagination?.total ?? data.items.length,
            page: params.page,
            pageSize: params.pageSize,
            items: params.includePrompts
              ? data.items
              : data.items.map((routine) => ({
                  id: routine.id,
                  name: routine.name,
                  owner: routine.owner
                    ? {
                        id: routine.owner.id,
                        name: memberName(routine.owner),
                      }
                    : null,
                  trigger: {
                    kind: routine.triggerKind,
                    cronExpression: routine.cronExpression,
                    timezone: routine.timezone,
                    events: routine.triggerEvents,
                  },
                  enabled: routine.enabled,
                })),
          }),
      );
    }

    if (params.action === "runs") {
      const parsed = IdSchema.safeParse(params);
      if (!parsed.success) return mcpValidationFailure(parsed.error);

      return runInteractor(
        getGetRoutineRunsInteractor().invoke({
          id: parsed.data.id,
          cursor: params.cursor,
        }),
        (data) => toonResult({ nextCursor: data.nextCursor, items: data.runs }),
      );
    }

    if (params.action === "create" || params.action === "update") {
      if (params.action === "update") {
        const parsed = IdSchema.safeParse(params);
        if (!parsed.success) return mcpValidationFailure(parsed.error);
      }

      return runInteractor(
        getUpsertRoutineInteractor().invoke({
          id: params.action === "create" ? undefined : params.id,
          name: params.name,
          prompt: params.prompt,
          enabled: params.action === "create" ? (params.enabled ?? false) : params.enabled,
          triggerKind: params.triggerKind,
          cronExpression: params.cronExpression,
          timezone: params.timezone,
          triggerEvents: params.triggerEvents,
          recordTrigger: params.recordTrigger,
          recordSources: params.recordSources,
          expectedSchemaRevision: params.expectedSchemaRevision,
          debounceSeconds: params.debounceSeconds,
        }),
        (routine) =>
          toonResult({
            id: routine.id,
            name: routine.name,
            enabled: routine.enabled,
          }),
      );
    }

    const parsed = IdSchema.safeParse(params);
    if (!parsed.success) return mcpValidationFailure(parsed.error);

    if (params.action === "pause") {
      return runInteractor(getPauseRoutineInteractor().invoke({ id: parsed.data.id }), (routine) =>
        toonResult({
          id: routine.id,
          name: routine.name,
          enabled: routine.enabled,
        }),
      );
    }

    if (params.action === "run_now") {
      return runInteractor(getRunRoutineNowInteractor().invoke({ id: parsed.data.id }), () =>
        toonResult({ id: parsed.data.id, started: true }),
      );
    }

    return runInteractor(getDeleteRoutineInteractor().invoke({ id: parsed.data.id }), (deleted) =>
      toonResult({
        deleted: true,
        id: deleted.id,
        trashBatchId: deleted.trashBatchId,
      }),
    );
  },
};
