import type { RecordActivityWidgetDto } from "@/features/widget/record-activity-widget.schema";
import type * as RecordActivityWidgetModule from "@/features/widget/record-activity-widget.schema";
import type * as RecordWidgetModule from "@/features/widget/record-widget.schema";
import type * as RecordCalendarWidgetModule from "@/features/widget/record-calendar-widget.schema";
import type * as RecordMapWidgetModule from "@/features/widget/record-map-widget.schema";
import type * as SaveWidgetModule from "@/features/widget/save-widget.interactor";
import { z, type ZodType } from "zod";
import { RecordActivityQuerySchema } from "@/ee/messaging/activities/record-activities.schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decode } from "@toon-format/toon";
import { createTranslator } from "next-intl";

import messages from "@/i18n/locales/en.json";

import { TOOL_GUIDANCE } from "@/features/mcp-tools/tool-guidance";
import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE, createMockDiModule } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
const spies = vi.hoisted(() => ({
  deleteWidget: vi.fn(),
  getWidgetById: vi.fn(),
  getRecordWidget: vi.fn(),
  getWidgets: vi.fn(),
  upsertWidget: vi.fn(),
  upsertRecordWidget: vi.fn(),
  upsertRecordActivityWidget: vi.fn(),
  upsertRecordCalendarWidget: vi.fn(),
  upsertRecordMapWidget: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: (namespace: "Common.errors") =>
    Promise.resolve(createTranslator({ locale: "en", messages, namespace })),
}));
vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", async () => {
  const { SaveWidgetInteractor } = await vi.importActual<typeof SaveWidgetModule>(
    "@/features/widget/save-widget.interactor",
  );
  const { RecordWidgetInputSchema } = await vi.importActual<typeof RecordWidgetModule>(
    "@/features/widget/record-widget.schema",
  );
  const { RecordActivityWidgetInputSchema } = await vi.importActual<typeof RecordActivityWidgetModule>(
    "@/features/widget/record-activity-widget.schema",
  );
  const { RecordCalendarWidgetInputSchema } = await vi.importActual<typeof RecordCalendarWidgetModule>(
    "@/features/widget/record-calendar-widget.schema",
  );
  const { RecordMapWidgetInputSchema } = await vi.importActual<typeof RecordMapWidgetModule>(
    "@/features/widget/record-map-widget.schema",
  );
  const validated = (schema: ZodType, spy: (input: unknown) => unknown) => ({
    invoke: (input: unknown) => {
      const parsed = schema.safeParse(input);
      return parsed.success ? spy(parsed.data) : Promise.resolve({ ok: false, error: parsed.error });
    },
  });
  return {
    ...createMockDiModule(() => mockUser),
    getSaveWidgetInteractor: () =>
      new SaveWidgetInteractor(
        {
          findOwnedWidgetKind: async (id: string) => {
            const found = (await spies.getWidgetById({ id })) as
              | { ok: boolean; data?: { kind: "chart" | "activityTimeline" } | null }
              | undefined;
            return found?.ok && found.data ? found.data.kind : null;
          },
        },
        validated(RecordWidgetInputSchema, spies.upsertRecordWidget) as never,
        validated(RecordActivityWidgetInputSchema, spies.upsertRecordActivityWidget) as never,
        validated(RecordCalendarWidgetInputSchema, spies.upsertRecordCalendarWidget) as never,
        validated(RecordMapWidgetInputSchema, spies.upsertRecordMapWidget) as never,
      ),
    getDeleteWidgetInteractor: () => ({ invoke: spies.deleteWidget }),
    getGetWidgetByIdInteractor: () => ({ invoke: spies.getWidgetById }),
    getGetRecordWidgetInteractor: () => ({ invoke: spies.getRecordWidget }),
    getGetWidgetSummariesInteractor: () => ({ invoke: spies.getWidgets }),
  };
});

import { WidgetKind } from "@/generated/prisma";
import type { RecordWidgetDto } from "@/features/widget/record-widget.schema";
import { RecordMeasureSchema } from "@/features/records/record-measure.schema";
import { DisplayType } from "@/features/widget/widget.schema";
import { WIDGET_READ_CONCURRENCY } from "@/features/widget/widget-dto-reader";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { manageWidgetsTool } from "../widget.mcp-tools";
import { mcpToolResultText } from "../mcp-tool";
import { formatDatesInResponse } from "../utils";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

const WIDGET_ID = "16000000-0000-4000-8000-000000000001";
const RECORD_ID = "16000000-0000-4000-8000-000000000002";
const relationshipFilter = {
  kind: "record" as const,
  typeId: RECORD_ID,
  operator: "in" as const,
  recordIds: [RECORD_ID],
};
const activityQuery = RecordActivityQuerySchema.parse({
  scope: { records: [], typeIds: [RECORD_ID] },
  kinds: ["audit", "message"],
  filters: [relationshipFilter],
});
const activityPreconditions = {
  expectedRevision: 3,
  idempotencyKey: "activity-widget-retry",
};

function chartWidget(overrides: Partial<RecordWidgetDto> = {}): RecordWidgetDto {
  return {
    id: WIDGET_ID,
    viewId: null,
    userId: mockUser.id,
    companyId: mockUser.companyId,
    kind: "chart",
    version: 1,
    name: "Deals",
    measure: RecordMeasureSchema.parse({
      source: { typeId: RECORD_ID },
      aggregation: "count",
      valueFieldId: null,
      groupBy: null,
    }),
    displayOptions: {
      displayType: DisplayType.verticalBarChart,
      showFilters: false,
    },
    data: {
      schemaRevision: 3,
      attribution: "full",
      groups: [],
      total: {
        count: 0,
        result: {
          state: "value",
          value: { kind: "decimal", value: "0", currency: null },
        },
      },
    },
    status: "ready",
    groupOptions: [],
    layout: null,
    isTemplate: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

function activityWidget(overrides: Partial<RecordActivityWidgetDto> = {}): RecordActivityWidgetDto {
  return {
    id: WIDGET_ID,
    viewId: null,
    userId: mockUser.id,
    companyId: mockUser.companyId,
    kind: WidgetKind.activityTimeline,
    name: "Recent activity",
    activityQuery,
    version: 1,
    schemaRevision: 3,
    status: "ready",
    data: { items: [], availableSources: ["audit"], nextCursor: null },
    displayOptions: { showFilters: false },
    layout: null,
    isTemplate: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

async function run(args: Record<string, unknown>) {
  return mcpToolResultText(await runWithTenant(mockUser, () => manageWidgetsTool.execute(args)));
}

const chartCreate = {
  action: "create",
  name: "Deals",
  measure: chartWidget().measure,
  displayOptions: chartWidget().displayOptions,
  expectedRevision: 3,
  idempotencyKey: "widget-retry-key",
} as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("manage_widgets create", () => {
  it("creates a record measure through the shared version-two interactor", async () => {
    spies.upsertRecordWidget.mockResolvedValue({
      ok: true,
      data: chartWidget(),
    });
    const result = await run(chartCreate);
    expect(spies.upsertRecordWidget).toHaveBeenCalledWith({
      kind: "chart",
      name: "Deals",
      measure: chartCreate.measure,
      displayOptions: chartCreate.displayOptions,
      expectedRevision: 3,
      idempotencyKey: "widget-retry-key",
    });
    expect(spies.upsertWidget).not.toHaveBeenCalled();
    expect(decode(result)).toEqual({
      id: WIDGET_ID,
      kind: "chart",
      name: "Deals",
      version: 1,
    });
  });
  it("creates a chart at a requested grid position in the same call and echoes the saved layout", async () => {
    const layout = { x: 4, y: 2, w: 6, h: 3 };
    spies.upsertRecordWidget.mockResolvedValue({
      ok: true,
      data: { ...chartWidget(), layout: { lg: { i: WIDGET_ID, ...layout } } },
    });
    const result = await run({ ...chartCreate, layout });
    expect(spies.upsertRecordWidget).toHaveBeenCalledWith(expect.objectContaining({ layout }));
    expect(decode(result)).toMatchObject({ id: WIDGET_ID, layout });
    expect(await run({ ...chartCreate, layout: { x: 8, y: 0, w: 6, h: 3 } })).toContain("Validation error:");
    expect(spies.upsertRecordWidget).toHaveBeenCalledTimes(1);
  });

  it("rejects retired entity chart contracts and missing concurrency preconditions", async () => {
    expect(await run({ action: "create", name: "Legacy", entityType: "deal" })).toContain("Validation error:");
    const incomplete = { ...chartCreate, expectedRevision: undefined };
    expect(await run(incomplete)).toContain("Validation error:");
    expect(spies.upsertRecordWidget).not.toHaveBeenCalled();
    expect(spies.upsertWidget).not.toHaveBeenCalled();
  });

  it("creates a generic activity widget through the versioned interactor", async () => {
    spies.upsertRecordActivityWidget.mockResolvedValue({
      ok: true,
      data: activityWidget(),
    });
    const result = await run({
      action: "create",
      kind: "activityTimeline",
      name: "Recent activity",
      activityQuery,
      ...activityPreconditions,
      showFilters: false,
    });
    expect(spies.upsertRecordActivityWidget).toHaveBeenCalledWith({
      kind: "activityTimeline",
      name: "Recent activity",
      activityQuery,
      ...activityPreconditions,
      displayOptions: { showFilters: false },
    });
    expect(spies.upsertWidget).not.toHaveBeenCalled();
    expect(decode(result)).toEqual({
      id: WIDGET_ID,
      kind: "activityTimeline",
      name: "Recent activity",
      version: 1,
    });
  });
  it("creates calendar and map widgets through their own interactors", async () => {
    const calendarQuery = {
      source: { typeId: RECORD_ID, filters: [], relationships: [] },
      dateFieldId: RECORD_ID,
      layout: "upcoming",
      timeZone: "Europe/Berlin",
    };
    spies.upsertRecordCalendarWidget.mockResolvedValue({
      ok: true,
      data: { id: WIDGET_ID, kind: "calendar", name: "Due soon", version: 1, layout: null },
    });
    const calendar = await run({
      action: "create",
      kind: "calendar",
      name: "Due soon",
      calendarQuery,
      showFilters: true,
      ...activityPreconditions,
    });
    expect(spies.upsertRecordCalendarWidget).toHaveBeenCalledWith({
      kind: "calendar",
      name: "Due soon",
      calendarQuery: {
        ...calendarQuery,
        days: 14,
        showOverdue: true,
        amountFieldId: null,
        aggregation: "count",
      },
      displayOptions: { showFilters: true },
      ...activityPreconditions,
    });
    expect(decode(calendar)).toEqual({ id: WIDGET_ID, kind: "calendar", name: "Due soon", version: 1 });

    const mapQuery = { source: { typeId: RECORD_ID, filters: [], relationships: [] }, addressFieldId: RECORD_ID };
    spies.upsertRecordMapWidget.mockResolvedValue({
      ok: true,
      data: { id: RECORD_ID, kind: "map", name: "Customers", version: 1, layout: null },
    });
    await run({
      action: "create",
      kind: "map",
      name: "Customers",
      mapQuery,
      showFilters: false,
      ...activityPreconditions,
    });
    expect(spies.upsertRecordMapWidget).toHaveBeenCalledWith({
      kind: "map",
      name: "Customers",
      mapQuery: { ...mapQuery, colorFieldId: null, sizeFieldId: null, detailFieldId: null },
      displayOptions: { showFilters: false },
      ...activityPreconditions,
    });
    expect(
      await run({ action: "create", kind: "map", name: "Customers", calendarQuery, ...activityPreconditions }),
    ).toContain("Validation error:");
    expect(
      await run({
        action: "create",
        kind: "calendar",
        name: "Due soon",
        calendarQuery: { ...calendarQuery, timeZone: "Atlantis/Lost" },
        ...activityPreconditions,
      }),
    ).toContain("Validation error:");
  });

  it("reads another window of a calendar widget only through get", async () => {
    spies.getRecordWidget.mockResolvedValue({ ok: true, data: chartWidget() });
    await run({ action: "get", ids: [WIDGET_ID], window: { from: "2026-10-01", to: "2026-10-31" } });
    expect(spies.getRecordWidget).toHaveBeenCalledWith({
      id: WIDGET_ID,
      window: { from: "2026-10-01", to: "2026-10-31" },
    });
    expect(await run({ action: "get", ids: [WIDGET_ID], window: { from: "2026-10-01", to: "2026-12-31" } })).toContain(
      "Validation error:",
    );
    expect(
      await run({
        action: "update",
        id: WIDGET_ID,
        name: "Renamed",
        expectedRevision: 3,
        expectedVersion: 1,
        idempotencyKey: "rename-window-test",
        window: { from: "2026-10-01", to: "2026-10-02" },
      }),
    ).toContain("window");
  });

  it("rejects omitted preconditions and retired activity filters without writing", async () => {
    expect(
      await run({
        action: "create",
        kind: "activityTimeline",
        name: "Recent activity",
        activityQuery,
      }),
    ).toContain("Validation error:");
    expect(
      await run({
        action: "create",
        kind: "activityTimeline",
        name: "Recent activity",
        timelineFilters: [],
        ...activityPreconditions,
      }),
    ).toContain("Validation error:");
    expect(spies.upsertRecordActivityWidget).not.toHaveBeenCalled();
  });

  it("rejects fields from the other widget kind", async () => {
    expect(await run({ ...chartCreate, timelineFilters: [relationshipFilter] })).toContain("Validation error:");
    expect(
      await run({
        action: "create",
        kind: WidgetKind.activityTimeline,
        name: "Recent activity",
        entityType: "contact",
      }),
    ).toContain("Validation error:");
    expect(spies.upsertWidget).not.toHaveBeenCalled();
  });

  it("enforces bounded, typed record filter shapes", () => {
    const base = {
      action: "create",
      kind: "activityTimeline",
      name: "Recent activity",
      ...activityPreconditions,
    };
    for (const filters of [
      [{ ...relationshipFilter, recordIds: [] }],
      [{ ...relationshipFilter, operator: "hasSome" }],
      Array.from({ length: 21 }, () => relationshipFilter),
      [{ ...relationshipFilter, workspaceId: RECORD_ID }],
    ]) {
      expect(
        manageWidgetsTool.inputSchema.safeParse({
          ...base,
          activityQuery: { ...activityQuery, filters },
        }).success,
      ).toBe(false);
    }
    expect(
      manageWidgetsTool.inputSchema.safeParse({
        ...base,
        activityQuery: {
          ...activityQuery,
          filters: [relationshipFilter, { kind: "source", operator: "notIn", values: ["message"] }],
        },
      }).success,
    ).toBe(true);
  });
});

describe("manage_widgets update", () => {
  it.each([
    {
      action: "create",
      name: "Deals",
      measure: chartCreate.measure,
      displayOptions: chartCreate.displayOptions,
    },
    { action: "update", id: WIDGET_ID, expectedVersion: 1, name: "Renamed" },
  ])("rejects missing $action guards with read guidance before looking up or saving a widget", async (input) => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: chartWidget() });

    const parsed = manageWidgetsTool.inputSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    if (parsed.success) throw new Error("Expected missing write guards to be rejected");
    expect(parsed.error.issues.map((issue) => issue.path)).toEqual([["expectedRevision"], ["idempotencyKey"]]);

    const result = await run(input);
    expect(result).toContain("expectedRevision is required for create and update");
    expect(result).toContain("get_record_model");
    expect(result).toContain("idempotencyKey is required for create and update");
    expect(spies.getWidgetById).not.toHaveBeenCalled();
    expect(spies.upsertRecordWidget).not.toHaveBeenCalled();
    expect(spies.upsertRecordActivityWidget).not.toHaveBeenCalled();
    expect(spies.upsertRecordCalendarWidget).not.toHaveBeenCalled();
    expect(spies.upsertRecordMapWidget).not.toHaveBeenCalled();
  });

  it("requires the saved version on update before looking up the widget", async () => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: chartWidget() });

    const result = await run({
      action: "update",
      id: WIDGET_ID,
      name: "Renamed",
      expectedRevision: 3,
      idempotencyKey: "update-retry-key",
    });

    expect(result).toContain("expectedVersion is required for update");
    expect(result).toContain("get or list");
    expect(spies.getWidgetById).not.toHaveBeenCalled();
    expect(spies.upsertRecordWidget).not.toHaveBeenCalled();
  });

  it("forwards only the changed chart fields and the caller's concurrency preconditions to the stored kind", async () => {
    const stored = chartWidget();
    spies.getWidgetById.mockResolvedValue({ ok: true, data: stored });
    spies.upsertRecordWidget.mockResolvedValue({
      ok: true,
      data: chartWidget({ name: "Renamed", version: 2 }),
    });
    const result = await run({
      action: "update",
      id: WIDGET_ID,
      name: "Renamed",
      expectedRevision: 3,
      expectedVersion: 1,
      idempotencyKey: "update-retry-key",
    });
    expect(spies.upsertRecordWidget).toHaveBeenCalledWith({
      kind: stored.kind,
      id: WIDGET_ID,
      name: "Renamed",
      expectedRevision: 3,
      expectedVersion: 1,
      idempotencyKey: "update-retry-key",
    });
    expect(decode(result)).toMatchObject({
      kind: "chart",
      name: "Renamed",
      version: 2,
    });
  });

  it("forwards a timeline rename without its omitted configuration", async () => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: activityWidget() });
    spies.upsertRecordActivityWidget.mockResolvedValue({
      ok: true,
      data: activityWidget({ name: "Renamed", version: 2 }),
    });
    const result = await run({
      action: "update",
      id: WIDGET_ID,
      name: "Renamed",
      expectedVersion: 1,
      ...activityPreconditions,
    });
    expect(spies.upsertRecordActivityWidget).toHaveBeenCalledWith({
      kind: "activityTimeline",
      id: WIDGET_ID,
      name: "Renamed",
      expectedVersion: 1,
      ...activityPreconditions,
    });
    expect(decode(result)).toMatchObject({
      kind: "activityTimeline",
      version: 2,
    });
  });
  it("clears filters only with an explicit replacement query and retains false", async () => {
    const replacement = { ...activityQuery, filters: [] };
    spies.getWidgetById.mockResolvedValue({ ok: true, data: activityWidget() });
    spies.upsertRecordActivityWidget.mockResolvedValue({
      ok: true,
      data: activityWidget({ activityQuery: replacement }),
    });
    await run({
      action: "update",
      id: WIDGET_ID,
      expectedVersion: 1,
      ...activityPreconditions,
      activityQuery: replacement,
      showFilters: false,
    });
    expect(spies.upsertRecordActivityWidget).toHaveBeenCalledWith(
      expect.objectContaining({
        activityQuery: replacement,
        displayOptions: { showFilters: false },
      }),
    );
  });

  it("rejects kind and cross-kind fields without writing", async () => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: activityWidget() });

    expect(
      await run({
        action: "update",
        id: WIDGET_ID,
        kind: WidgetKind.chart,
      }),
    ).toContain("Validation error:");
    expect(
      await run({
        action: "update",
        id: WIDGET_ID,
        aggregationType: "count",
      }),
    ).toContain("Validation error:");
    expect(spies.upsertWidget).not.toHaveBeenCalled();
  });

  it("rejects activity-only fields on a stored chart", async () => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: chartWidget() });

    expect(await run({ action: "update", id: WIDGET_ID, timelineFilters: [] })).toContain("Validation error:");
    expect(spies.upsertWidget).not.toHaveBeenCalled();
  });
});

describe("manage_widgets read and delete", () => {
  it("lists and gets mixed widget kinds with reusable activity filters", async () => {
    spies.getWidgets.mockResolvedValue({
      ok: true,
      data: { items: [chartWidget(), activityWidget({ id: RECORD_ID })] },
    });
    const list = await run({ action: "list" });
    expect(decode(list)).toEqual({
      items: [
        {
          id: WIDGET_ID,
          name: "Deals",
          kind: WidgetKind.chart,
          version: 1,
          viewId: null,
          layout: { x: 0, y: 0, w: 4, h: 6 },
        },
        {
          id: RECORD_ID,
          name: "Recent activity",
          kind: WidgetKind.activityTimeline,
          version: 1,
          viewId: null,
          layout: { x: 4, y: 0, w: 6, h: 6 },
        },
      ],
      total: 2,
    });

    spies.getRecordWidget.mockResolvedValueOnce({ ok: true, data: chartWidget() }).mockResolvedValueOnce({
      ok: true,
      data: activityWidget({ id: RECORD_ID }),
    });
    const get = await run({ action: "get", ids: [WIDGET_ID, RECORD_ID] });
    expect(decode(get)).toEqual({
      items: formatDatesInResponse([chartWidget(), activityWidget({ id: RECORD_ID })]),
    });
  });

  it("reads a whole dashboard of ids a few at a time and keeps their order", async () => {
    const ids = Array.from({ length: 30 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    let reading = 0;
    let peak = 0;
    spies.getRecordWidget.mockImplementation(async ({ id }: { id: string }) => {
      reading += 1;
      peak = Math.max(peak, reading);
      await new Promise((resolve) => setTimeout(resolve, 2));
      reading -= 1;
      return { ok: true, data: chartWidget({ id }) };
    });

    const get = decode(await run({ action: "get", ids })) as { items: Array<{ id: string }> };
    spies.getRecordWidget.mockReset();

    expect(get.items.map((item) => item.id)).toEqual(ids);
    expect(peak).toBe(WIDGET_READ_CONCURRENCY);
  });

  it("answers a missing id with an id-keyed error that fits the output schema and keeps the found widgets", async () => {
    spies.getRecordWidget
      .mockResolvedValueOnce({ ok: true, data: chartWidget() })
      .mockResolvedValueOnce(failNotFound(CustomErrorCode.widgetNotFound));

    const output = await manageWidgetsTool.execute(
      manageWidgetsTool.inputSchema.parse({
        action: "get",
        ids: [WIDGET_ID, RECORD_ID],
      }),
    );

    if (typeof output === "string" || !("structuredContent" in output))
      throw new Error("Expected a structured MCP result");
    expect(manageWidgetsTool.outputSchema.safeParse(output.structuredContent).success).toBe(true);
    expect(decode(output.text)).toEqual({
      items: formatDatesInResponse([
        chartWidget(),
        { id: RECORD_ID, error: "✖ Widget ID not found or not accessible." },
      ]),
    });
  });

  it("deletes either stored kind after existence is confirmed", async () => {
    spies.getWidgetById.mockResolvedValue({ ok: true, data: activityWidget() });
    spies.deleteWidget.mockResolvedValue({
      ok: true,
      data: {
        id: WIDGET_ID,
        trashBatchId: "40000000-0000-4000-8000-0000000000b1",
      },
    });

    expect(decode(await run({ action: "delete", id: WIDGET_ID }))).toEqual({
      id: WIDGET_ID,
      deleted: true,
      trashBatchId: "40000000-0000-4000-8000-0000000000b1",
    });
    expect(spies.deleteWidget).toHaveBeenCalledWith({ id: WIDGET_ID });
  });
});

describe("manage_widgets description", () => {
  it("advertises action-dependent guards while leaving list, get and delete free of write guards", () => {
    const schema = z.toJSONSchema(manageWidgetsTool.inputSchema, {
      io: "input",
    });
    expect(schema.required).toEqual(["action"]);
    expect(schema.properties?.action).toMatchObject({
      description: expect.stringContaining("update: id, expectedVersion, expectedRevision, idempotencyKey"),
    });
    expect(schema.properties?.expectedRevision).toMatchObject({
      description: expect.stringContaining("configuration revision"),
    });
    expect(schema.properties?.expectedVersion).toMatchObject({ description: expect.stringContaining("get or list") });
    expect(schema.properties?.idempotencyKey).toMatchObject({
      description: expect.stringContaining("create and update"),
    });
    for (const input of [{ action: "list" }, { action: "get", ids: [WIDGET_ID] }, { action: "delete", id: WIDGET_ID }])
      expect(manageWidgetsTool.inputSchema.safeParse(input).success).toBe(true);
  });

  it("keeps widgets for widget requests and sends data questions to the record query tools", () => {
    expect(manageWidgetsTool.description).toContain(
      "Reads, creates, changes and deletes dashboard widgets. A created widget stays on the dashboard.",
    );
    expect(TOOL_GUIDANCE.manage_widgets).toContain(
      "Use when the user asks to see, create, change or delete dashboard widgets. A created widget stays on their dashboard, so never create or update one to work out an answer; answer data questions with query_crm_measure or query_crm_records.",
    );
    expect(manageWidgetsTool.description).not.toContain("answers questions like");
    expect(manageWidgetsTool.description).not.toContain("analyze_records");
  });
});
