import type { RootStore } from "@/core/stores/root.store";
import { createCrmPreset } from "@/features/records/crm-preset";
import { RecordWidgetDtoSchema } from "@/features/widget/record-widget.schema";
import { RecordActivityWidgetDtoSchema } from "@/features/widget/record-activity-widget.schema";
import { ChartColor, DisplayType, type WidgetDto } from "@/features/widget/widget.schema";
import { WidgetKind } from "@/generated/prisma";
import { randomUUID } from "node:crypto";
import { runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isRecordWidgetForm } from "../record-widget-form";
import { WidgetModalStore } from "../widget-modal.store";

const mocks = vi.hoisted(() => ({
  deleteWidgetAction: vi.fn(),
  getCompanyWidgetsAction: vi.fn(),
  getWidgetByIdAction: vi.fn(),
  upsertRecordWidgetAction: vi.fn(),
  upsertRecordActivityWidgetAction: vi.fn(),
  upsertRecordCalendarWidgetAction: vi.fn(),
  upsertRecordMapWidgetAction: vi.fn(),
}));
const records = vi.hoisted(() => ({ getRecordModelAction: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("../../actions", () => mocks);
vi.mock("../../../records/actions", () => records);
vi.mock("@/app/components/global-search/actions", () => ({
  resolveSearchReferencesAction: vi.fn(() => new Promise(() => undefined)),
}));
const model = createCrmPreset(randomUUID());
const discovery = {
  schemaRevision: model.revision,
  canManageSchema: true,
  total: model.types.length,
  types: model.types
    .filter((type) => !type.embedded)
    .map((type) => ({
      ...type,
      fieldCount: 3,
      recordCount: 0,
      permittedActions: ["readAll" as const],
    })),
};
const displayOptions = {
  barColors: [ChartColor.primary1],
  displayType: DisplayType.verticalBarChart,
  reverseXAxis: false,
  reverseYAxis: false,
  useGroupColors: true,
  showLegend: true,
  showFilters: true,
};
function chart(name = "Value", id = randomUUID()) {
  return RecordWidgetDtoSchema.parse({
    id,
    name,
    companyId: "company",
    userId: "member",
    kind: "chart",
    version: 2,
    measure: {
      source: { typeId: model.types[0].id, filters: [], relationships: [] },
      aggregation: "count",
      valueFieldId: null,
      groupBy: null,
      groupLimit: 100,
    },
    displayOptions,
    layout: null,
    viewId: null,
    isTemplate: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    data: null,
    status: "unavailable",
    groupOptions: [],
  });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
function setup() {
  const refresh = vi.fn().mockResolvedValue(undefined),
    removeItem = vi.fn().mockResolvedValue(undefined),
    items: WidgetDto[] = [];
  const root = {
    localeStore: { getTranslation: (key: string) => key },
    userStore: { canAccess: vi.fn(() => true) },
    widgetsStore: { items, refresh, removeItem },
  } as unknown as RootStore;
  const store = new WidgetModalStore(root, discovery);
  const stop = store.connect();
  return { store, root, refresh, removeItem, items, stop };
}
function start(store: WidgetModalStore) {
  store.add();
  store.startFromKind(WidgetKind.chart);
  store.onChange("name", "Pipeline");
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCompanyWidgetsAction.mockResolvedValue({ ok: true, data: { widgets: [] } });
  mocks.getWidgetByIdAction.mockResolvedValue({
    ok: false,
    failure: { kind: "not_found", issues: [{ code: "custom", path: [], message: "unavailable" }] },
  });
});

describe("generic widget modal", () => {
  it("refreshes an accepted earlier activity widget without replacing a newer chart draft", async () => {
    const { store, refresh } = setup();
    store.add();
    store.startFromKind(WidgetKind.activityTimeline, { activityName: "Earlier activity" });
    const response = deferred<{ ok: true; data: WidgetDto }>();
    mocks.upsertRecordActivityWidgetAction.mockReturnValueOnce(response.promise);
    const save = store.onSubmit();
    store.close();
    start(store);
    store.onChange("name", "Later chart draft");
    response.resolve({
      ok: true,
      data: RecordActivityWidgetDtoSchema.parse({
        id: randomUUID(),
        kind: "activityTimeline",
        version: 1,
        userId: "member",
        companyId: "company",
        name: "Earlier activity",
        activityQuery: { scope: { typeIds: [], records: [] }, kinds: ["audit"], filters: [] },
        displayOptions: { showFilters: true },
        layout: null,
        viewId: null,
        isTemplate: false,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        schemaRevision: 1,
        data: null,
        status: "unavailable",
      }),
    });
    await save;
    expect(refresh).toHaveBeenCalledOnce();
    expect(store.form).toMatchObject({ name: "Later chart draft", kind: "chart" });
    expect(store.isOpen).toBe(true);
    expect(store.isLoading).toBe(false);
  });
  it("offers chart and activity creation from accessible metadata", () => {
    const { store } = setup();
    expect(store.availableKinds).toEqual(["chart", "calendar", "map", "activityTimeline"]);
  });
  it("does not offer creation without accessible records or activity sources", () => {
    const { store } = setup();
    store.setRecordTypes({ ...discovery, types: [] });
    expect(store.availableKinds).not.toContain("chart");
  });
  it("creates a usable chart with the current revision and discovered type", () => {
    const { store } = setup();
    start(store);
    expect(store.form).toMatchObject({
      expectedRevision: 1,
      kind: "chart",
      measure: { aggregation: "count", source: { typeId: discovery.types[0].id } },
    });
  });
  it("resets filters and measures when the source type changes", () => {
    const { store } = setup();
    start(store);
    if (!isRecordWidgetForm(store.form)) throw new Error("chart expected");
    store.onChange("measure.aggregation", "sum");
    store.onChange("measure.valueFieldId", model.types[0].primaryFieldId);
    store.onChange("measure.source.typeId", discovery.types[1].id);
    expect(store.form.measure).toMatchObject({
      aggregation: "count",
      valueFieldId: null,
      source: { typeId: discovery.types[1].id, filters: [], relationships: [] },
    });
  });
  it("opens cached content immediately while refreshing its saved version", async () => {
    const { store, items } = setup(),
      old = chart("Cached"),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    items.push(old);
    mocks.getWidgetByIdAction.mockReturnValueOnce(wait.promise);
    const load = store.loadById(old.id);
    expect(store.form.name).toBe("Cached");
    expect(store.isHydrating).toBe(true);
    wait.resolve({ ok: true, data: { ...old, name: "Persisted", version: 3 } });
    await load;
    expect(store.form).toMatchObject({ name: "Persisted", expectedVersion: 3 });
    expect(store.isHydrating).toBe(false);
  });
  it("keeps the latest edit when refreshes finish out of order", async () => {
    const { store } = setup(),
      a = chart("Older"),
      b = chart("Newest"),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    mocks.getWidgetByIdAction.mockReturnValueOnce(wait.promise).mockResolvedValueOnce({ ok: true, data: b });
    const load = store.loadById(a.id);
    await store.loadById(b.id);
    wait.resolve({ ok: true, data: a });
    await load;
    expect(store.form.name).toBe("Newest");
  });
  it("discards a pending edit when the modal closes", async () => {
    const { store } = setup(),
      old = chart(),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    mocks.getWidgetByIdAction.mockReturnValueOnce(wait.promise);
    const load = store.loadById(old.id);
    store.close();
    wait.resolve({ ok: true, data: old });
    await load;
    expect(store.isOpen).toBe(false);
    expect(store.form.id).toBeUndefined();
  });
  it("does not overwrite a new draft with an earlier load", async () => {
    const { store } = setup(),
      old = chart(),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    mocks.getWidgetByIdAction.mockReturnValueOnce(wait.promise);
    const load = store.loadById(old.id);
    start(store);
    wait.resolve({ ok: true, data: old });
    await load;
    expect(store.form.name).toBe("Pipeline");
    expect(store.form.id).toBeUndefined();
  });
  it("creates a template copy without retaining the owner id or saved version", async () => {
    const { store } = setup(),
      old = chart();
    start(store);
    mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: { ...old, isTemplate: true } });
    expect(await store.loadTemplate(old.id)).toBe(true);
    expect(store.form).toMatchObject({ name: "Value", isTemplate: false });
    expect(store.form.id).toBeUndefined();
    expect(store.form.expectedVersion).toBeUndefined();
  });
  describe("time zone of the filters", () => {
    beforeEach(() => vi.stubEnv("TZ", "Asia/Tokyo"));
    afterEach(() => vi.unstubAllEnvs());

    it.each([
      [WidgetKind.chart, "measure"],
      [WidgetKind.calendar, "calendarQuery"],
      [WidgetKind.map, "mapQuery"],
    ] as const)("starts a new %s in the zone of its maker and keeps it when the list changes", (kind, query) => {
      const { store } = setup();
      store.add();
      store.startFromKind(kind);
      expect(store.form).toMatchObject({ [query]: { source: { timeZone: "Asia/Tokyo" } } });
      store.onChange(`${query}.source.typeId`, discovery.types[1].id);
      expect(store.form).toMatchObject({
        [query]: { source: { typeId: discovery.types[1].id, timeZone: "Asia/Tokyo" } },
      });
    });

    it("gives a saved chart without a zone the reader's and does not count that as an edit", async () => {
      const { store } = setup(),
        old = chart();
      mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: old });
      await store.loadById(old.id);
      expect(store.form).toMatchObject({ measure: { source: { timeZone: "Asia/Tokyo" } } });
      expect(store.hasUnsavedChanges).toBe(false);
    });

    it.each(["loadById", "loadTemplate"] as const)(
      "gives the filters and the intervals of a chart without a zone the same one: %s",
      async (load) => {
        const { store } = setup(),
          old = chart();
        old.measure.groupBy = { path: [], fieldId: "system:createdAt", dateInterval: "month" };
        start(store);
        mocks.getWidgetByIdAction.mockResolvedValueOnce({
          ok: true,
          data: { ...old, isTemplate: load === "loadTemplate" },
        });
        await store[load](old.id);
        expect(store.form).toMatchObject({
          name: old.name,
          measure: { source: { timeZone: "Asia/Tokyo" }, groupBy: { timeZone: "Asia/Tokyo" } },
        });
      },
    );

    it("keeps one zone in a calendar when somebody elsewhere changes its list", () => {
      const { store } = setup();
      store.add();
      store.startFromKind(WidgetKind.calendar);
      store.onChange("calendarQuery.timeZone", "Europe/Berlin");
      store.onChange("calendarQuery.source.typeId", discovery.types[1].id);
      expect(store.form).toMatchObject({
        calendarQuery: {
          timeZone: "Europe/Berlin",
          source: { typeId: discovery.types[1].id, timeZone: "Europe/Berlin" },
        },
      });
    });

    it("keeps the zone of a saved chart, but not in a copy of a template", async () => {
      const { store } = setup(),
        old = chart();
      old.measure.source.timeZone = "Europe/Berlin";
      old.measure.groupBy = {
        path: [],
        fieldId: "system:createdAt",
        dateInterval: "month",
        timeZone: "Europe/Berlin",
      };
      mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: old });
      await store.loadById(old.id);
      expect(store.form).toMatchObject({
        measure: { source: { timeZone: "Europe/Berlin" }, groupBy: { timeZone: "Europe/Berlin" } },
      });

      start(store);
      mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: { ...old, isTemplate: true } });
      await store.loadTemplate(old.id);
      expect(store.form).toMatchObject({
        measure: { source: { timeZone: "Asia/Tokyo" }, groupBy: { timeZone: "Asia/Tokyo" } },
      });
    });
  });
  it("retains a requested editor section while hydrating", async () => {
    const { store } = setup(),
      old = chart();
    mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: old });
    await store.openWithFilter(old.id, "filters");
    expect(store.expandedSection).toBe("filters");
  });
  it.each([
    [WidgetKind.chart, {}],
    [WidgetKind.activityTimeline, { activityName: "Activity" }],
    [WidgetKind.calendar, { calendarLayout: "upcoming" as const }],
    [WidgetKind.map, {}],
  ])("marks a blank %s name as required instead of saving", async (kind, options) => {
    const { store } = setup();
    store.add();
    store.startFromKind(kind, options);
    store.onChange("name", "   ");
    await store.onSubmit();
    expect(store.getError("name")).toEqual(["Common.errors.mustNotBeBlank"]);
    expect(store.isOpen).toBe(true);
    expect(store.isLoading).toBe(false);
    for (const save of [
      mocks.upsertRecordWidgetAction,
      mocks.upsertRecordActivityWidgetAction,
      mocks.upsertRecordCalendarWidgetAction,
      mocks.upsertRecordMapWidgetAction,
    ])
      expect(save).not.toHaveBeenCalled();
  });
  it("says in the words of the app that a name is too long", async () => {
    const { store } = setup();
    start(store);
    store.onChange("name", "a".repeat(256));
    await store.onSubmit();
    expect(store.getError("name")).toEqual(["Validation.textTooLong"]);
    expect(mocks.upsertRecordWidgetAction).not.toHaveBeenCalled();
  });
  it("ignores a duplicate submit while saving", async () => {
    const { store } = setup(),
      saved = chart("Pipeline"),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    start(store);
    mocks.upsertRecordWidgetAction.mockReturnValueOnce(wait.promise);
    const submit = store.onSubmit();
    await store.onSubmit();
    expect(mocks.upsertRecordWidgetAction).toHaveBeenCalledOnce();
    wait.resolve({ ok: true, data: saved });
    await submit;
    expect(store.isOpen).toBe(false);
  });
  it("reuses an idempotency key after a failed transport response", async () => {
    const { store } = setup();
    start(store);
    mocks.upsertRecordWidgetAction
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce({ ok: true, data: chart("Pipeline") });
    await expect(store.onSubmit()).rejects.toThrow("connection lost");
    await store.onSubmit();
    expect(mocks.upsertRecordWidgetAction.mock.calls[0][0].idempotencyKey).toBe(
      mocks.upsertRecordWidgetAction.mock.calls[1][0].idempotencyKey,
    );
  });
  it("changes the retry key when the payload changes", async () => {
    const { store } = setup();
    start(store);
    mocks.upsertRecordWidgetAction
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce({ ok: true, data: chart("Changed") });
    await expect(store.onSubmit()).rejects.toThrow();
    store.onChange("name", "Changed");
    await store.onSubmit();
    expect(mocks.upsertRecordWidgetAction.mock.calls[0][0].idempotencyKey).not.toBe(
      mocks.upsertRecordWidgetAction.mock.calls[1][0].idempotencyKey,
    );
  });
  it("starts a new idempotency key when the same widget is created again after reopening", async () => {
    const { store } = setup();
    mocks.upsertRecordWidgetAction.mockResolvedValue({ ok: true, data: chart("Pipeline") });
    start(store);
    await store.onSubmit();
    expect(store.isOpen).toBe(false);
    start(store);
    await store.onSubmit();
    expect(mocks.upsertRecordWidgetAction).toHaveBeenCalledTimes(2);
    expect(mocks.upsertRecordWidgetAction.mock.calls[0][0].idempotencyKey).not.toBe(
      mocks.upsertRecordWidgetAction.mock.calls[1][0].idempotencyKey,
    );
  });
  it("changes the retry key when the target dashboard view changes", async () => {
    const { store, root } = setup();
    start(store);
    mocks.upsertRecordWidgetAction
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce({ ok: true, data: chart("Pipeline") });
    await expect(store.onSubmit()).rejects.toThrow();
    Object.assign(root.widgetsStore, { activeViewKey: randomUUID() });
    await store.onSubmit();
    expect(mocks.upsertRecordWidgetAction.mock.calls[1][0].viewId).toBe(root.widgetsStore.activeViewKey);
    expect(mocks.upsertRecordWidgetAction.mock.calls[0][0].idempotencyKey).not.toBe(
      mocks.upsertRecordWidgetAction.mock.calls[1][0].idempotencyKey,
    );
  });
  it("retains the persisted version if refresh fails after save", async () => {
    const { store, refresh } = setup(),
      saved = chart("Pipeline");
    start(store);
    mocks.upsertRecordWidgetAction.mockResolvedValueOnce({ ok: true, data: saved });
    refresh.mockRejectedValueOnce(new Error("refresh failed"));
    await expect(store.onSubmit()).rejects.toThrow("refresh failed");
    expect(store.form).toMatchObject({ id: saved.id, expectedVersion: saved.version });
    expect(store.isLoading).toBe(false);
  });
  it("does not let a closed session's save replace a new draft", async () => {
    const { store, refresh } = setup(),
      wait = deferred<{ ok: true; data: WidgetDto }>();
    start(store);
    mocks.upsertRecordWidgetAction.mockReturnValueOnce(wait.promise);
    const submit = store.onSubmit();
    store.close();
    start(store);
    store.onChange("name", "New draft");
    wait.resolve({ ok: true, data: chart("Old saved") });
    await submit;
    expect(store.form.name).toBe("New draft");
    expect(store.isOpen).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("synchronizes an accepted earlier deletion while preserving the new widget draft", async () => {
    const { store, removeItem } = setup();
    const old = chart("Earlier saved widget");
    const response = deferred<{ ok: true; data: { id: string; trashBatchId: string } }>();
    mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: old });
    await store.loadById(old.id);
    mocks.deleteWidgetAction.mockReturnValueOnce(response.promise);
    const deletion = store.delete();
    store.close();
    start(store);
    store.onChange("name", "Later unsaved widget");
    response.resolve({ ok: true, data: { id: old.id, trashBatchId: "40000000-0000-4000-8000-0000000000b1" } });
    expect(await deletion).toEqual({ trashBatchId: "40000000-0000-4000-8000-0000000000b1" });
    expect(removeItem).toHaveBeenCalledWith(old.id);
    expect(store.form.name).toBe("Later unsaved widget");
    expect(store.isOpen).toBe(true);
    expect(store.isLoading).toBe(false);
  });
  it("deletes through the saved id and refreshes the owned collection", async () => {
    const { store, removeItem } = setup(),
      old = chart();
    mocks.getWidgetByIdAction.mockResolvedValueOnce({ ok: true, data: old });
    await store.loadById(old.id);
    mocks.deleteWidgetAction.mockResolvedValueOnce({
      ok: true,
      data: { id: old.id, trashBatchId: "40000000-0000-4000-8000-0000000000b1" },
    });
    expect(await store.delete()).toEqual({ trashBatchId: "40000000-0000-4000-8000-0000000000b1" });
    expect(mocks.deleteWidgetAction).toHaveBeenCalledWith({ id: old.id });
    expect(removeItem).toHaveBeenCalledWith(old.id);
    expect(store.isOpen).toBe(false);
  });
  it("builds activity drafts from the same generic scope and shared activity kinds", () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.activityTimeline, { activityName: "Recent activity" });
    expect(store.form).toMatchObject({
      kind: "activityTimeline",
      name: "Recent activity",
      activityQuery: { scope: { typeIds: [], records: [] }, filters: [] },
    });
  });
  it("initializes a grouping filter without erasing existing source filters", () => {
    const { store } = setup();
    start(store);
    store.onChange("measure.groupBy", { kind: "field", fieldId: model.types[0].primaryFieldId });
    if (!isRecordWidgetForm(store.form)) throw new Error("chart expected");
    expect(store.form.measure.groupBy?.filter).toEqual({ filters: [], relationships: [] });
  });
});

describe("widget preview ownership", () => {
  it("drops a closed widget preview without applying its revision to a new draft", async () => {
    const { store } = setup();
    start(store);
    const wait = deferred<{ schemaRevision: number }>();
    const preview = store.runPreview(() => wait.promise);
    store.close();
    start(store);
    store.onChange("name", "New draft");
    const revision = store.form.expectedRevision;
    wait.resolve({ schemaRevision: revision + 10 });
    expect(await preview).toBeUndefined();
    expect(store.form.name).toBe("New draft");
    expect(store.form.expectedRevision).toBe(revision);
  });

  it("rejects an earlier preview even after its query is selected again", async () => {
    const { store } = setup();
    start(store);
    const wait = deferred<string>();
    const previous = store.runPreview(() => wait.promise);
    store.onChange("measure.aggregation", "sum");
    store.onChange("measure.aggregation", "count");
    expect(await store.runPreview(() => Promise.resolve("Current count"))).toBe("Current count");
    wait.resolve("Old count");
    expect(await previous).toBeUndefined();
  });

  it("ignores a previous session failure while preserving failures for the current query", async () => {
    const { store } = setup();
    start(store);
    let reject!: (error: Error) => void;
    const previous = store.runPreview(
      () =>
        new Promise<string>((_, fail) => {
          reject = fail;
        }),
    );
    store.close();
    start(store);
    reject(new Error("Old query failed"));
    expect(await previous).toBeUndefined();
    await expect(store.runPreview(() => Promise.reject(new Error("Current query failed")))).rejects.toThrow(
      "Current query failed",
    );
  });

  it("keeps a valid preview when appearance changes without changing its data query", async () => {
    const { store } = setup();
    start(store);
    const wait = deferred<string>();
    const preview = store.runPreview(() => wait.promise);
    store.onChange("displayOptions.showLegend", false);
    wait.resolve("Current result");
    expect(await preview).toBe("Current result");
  });

  it("applies the same ownership guard to activity query changes", async () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.activityTimeline, { activityName: "History" });
    const wait = deferred<string>();
    const preview = store.runPreview(() => wait.promise);
    store.onChange("activityQuery.kinds", ["audit"]);
    wait.resolve("Old activity list");
    expect(await preview).toBeUndefined();
  });
});

describe("display type starters", () => {
  it("starts a chart draft with the chosen display type and the default data", () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.chart, { displayType: DisplayType.funnelChart });
    expect(store.creationStep).toBe("configure");
    expect(store.expandedSection).toBe("config");
    expect(store.form).toMatchObject({
      kind: "chart",
      displayOptions: { displayType: DisplayType.funnelChart },
      measure: { aggregation: "count", groupBy: null, source: { typeId: discovery.types[0].id } },
    });
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("ignores a display type for an activity timeline", () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.activityTimeline, { activityName: "Activity", displayType: DisplayType.number });
    expect(store.form).toMatchObject({ kind: "activityTimeline", name: "Activity" });
  });
});

describe("calendar and map starters", () => {
  const dealType = model.types.find((type) => type.label === "Deal") ?? model.types[1];
  const dealField = model.fields.find((field) => field.typeId === dealType.id);
  if (!dealField) throw new Error("The CRM preset has deal fields");
  const dateField = {
    ...dealField,
    id: randomUUID(),
    label: "Close date",
    valueType: "date" as const,
    multiple: false,
    archived: false,
    options: [],
  };
  const withDate = { ...model, fields: [...model.fields, dateField] };

  it("starts an upcoming calendar on the first list with a date field, even after the name was typed", async () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.calendar, { calendarLayout: "upcoming" });
    store.onChange("name", "Closing soon");
    expect(store.form).toMatchObject({ kind: "calendar", calendarQuery: { layout: "upcoming", dateFieldId: "" } });
    runInAction(() => {
      store.recordModel = withDate;
    });
    await Promise.resolve();
    expect(store.form).toMatchObject({
      kind: "calendar",
      name: "Closing soon",
      calendarQuery: { source: { typeId: dealType.id }, dateFieldId: dateField.id, timeZone: expect.any(String) },
    });
  });

  it("keeps a list the user chose even when it has no date field", async () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.calendar, { calendarLayout: "month" });
    const other = discovery.types.find((type) => type.id !== dealType.id && type.id !== discovery.types[0].id);
    if (!other) throw new Error("The CRM preset has a third list");
    store.onChange("calendarQuery.source.typeId", other.id);
    runInAction(() => {
      store.recordModel = withDate;
    });
    await Promise.resolve();
    expect(store.form).toMatchObject({ calendarQuery: { source: { typeId: other.id }, dateFieldId: "" } });
    expect(store.calendarDateFieldMissing).toBe(true);
  });

  it("asks for the fields of another list only until the dashboard is left", () => {
    const { store, stop } = setup();
    start(store);
    records.getRecordModelAction.mockClear();

    store.onChange("measure.source.typeId", model.types[1].id);
    expect(records.getRecordModelAction).toHaveBeenCalledOnce();

    stop();
    store.onChange("measure.source.typeId", model.types[0].id);
    expect(records.getRecordModelAction).toHaveBeenCalledOnce();
  });

  it("offers the map only with the record kinds and starts without optional fields", () => {
    const { store } = setup();
    store.add();
    store.startFromKind(WidgetKind.map);
    expect(store.form).toMatchObject({
      kind: "map",
      mapQuery: { colorFieldId: null, sizeFieldId: null, detailFieldId: null },
      displayOptions: { showFilters: true },
    });
  });
});
