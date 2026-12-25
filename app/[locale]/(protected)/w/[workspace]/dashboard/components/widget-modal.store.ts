import type { RootStore } from "@/core/stores/root.store";
import { ACTIVITY_KINDS } from "@/features/activities/activity-kinds";
import { recordActivityFilterCount } from "@/features/activities/record-activity-sources";
import type { DiscoveredRecordTypes } from "@/features/records/discover-record-types.interactor";
import { RecordActivityWidgetInputSchema } from "@/features/widget/record-activity-widget.schema";
import {
  CALENDAR_WIDGET_DEFAULT_DAYS,
  CalendarWidgetQuerySchema,
  RecordCalendarWidgetInputSchema,
  type CalendarWidgetLayout,
} from "@/features/widget/record-calendar-widget.schema";
import { MapWidgetQuerySchema, RecordMapWidgetInputSchema } from "@/features/widget/record-map-widget.schema";
import { RecordWidgetInputSchema } from "@/features/widget/record-widget.schema";
import type { CompanyWidget, WidgetDto } from "@/features/widget/widget.schema";
import {
  isRecordActivityWidget,
  isRecordCalendarWidget,
  isRecordMapWidget,
  isRecordWidget,
  widgetUsesGroupColors,
} from "@/features/widget/widget.schema";
import type { CalendarWidgetPreview } from "@/features/widget/preview-record-calendar-widget.interactor";
import type { MapWidgetPreview } from "@/features/widget/preview-record-map-widget.interactor";
import type { FormEvent } from "react";
import { z } from "zod";
import {
  previewCalendarWidgetAction,
  previewMapWidgetAction,
  previewRecordWidgetAction,
  upsertRecordActivityWidgetAction,
  upsertRecordCalendarWidgetAction,
  upsertRecordMapWidgetAction,
  upsertRecordWidgetAction,
} from "../actions";
import { getRecordModelAction } from "../../records/actions";
import { resolveSearchReferencesAction } from "@/app/components/global-search/actions";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { RecordSearchHit } from "@/features/records/record-search.schema";
import type { RecordWidgetPreview } from "@/features/widget/record-widget-reader";
import { RecordMeasureSchema } from "@/features/records/record-measure.schema";
import { isReadableRecordType } from "@/features/records/readable-record-type";
import type {
  RecordActivityWidgetForm,
  RecordCalendarWidgetForm,
  RecordMapWidgetForm,
  RecordWidgetForm,
} from "./record-widget-form";
import {
  isRecordActivityWidgetForm,
  isRecordCalendarWidgetForm,
  isRecordMapWidgetForm,
  isRecordWidgetForm,
  recordWidgetSourceTypeId,
} from "./record-widget-form";
import { calendarDateFieldsOf, mapAddressFieldsOf } from "./calendar-map-widget-fields";
import type { WidgetStarterChoice } from "./widget-starter-picker";

import { Resource, WidgetKind } from "@/generated/prisma";
import { cloneDeep, omit } from "lodash";
import { action, comparer, computed, makeObservable, observable, reaction, runInAction, toJS } from "mobx";

import { deleteWidgetAction, getCompanyWidgetsAction, getWidgetByIdAction } from "../actions";
import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import { GRID_COLS } from "./grid.constants";
import { type WidgetLayoutGeometry, widgetDefaultSize, widgetLayoutGeometry } from "@/features/widget/widget-grid";
import { withSourceTimeZone } from "@/features/widget/widget-source-time-zone";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { captureApplicationError, reportApplicationError } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { browserTimeZone } from "@/core/utils/time-zone";
import { parseInWords } from "@/core/validation/parse-in-words";
import { ChartColor, DisplayType } from "@/features/widget/widget.schema";
import { actionData, actionDataOrNull } from "@/core/utils/action-data";

type WidgetModalSection = "config" | "filters" | "activityFilters" | "display";
type WidgetCreationStep = "choose" | "configure";
export type WidgetModalForm =
  | RecordWidgetForm
  | RecordActivityWidgetForm
  | RecordCalendarWidgetForm
  | RecordMapWidgetForm;
type ActionOutcome<T> = { ok: true; data: T } | { ok: false };
type WidgetStartOptions = WidgetStarterChoice & { activityName?: string };

type WidgetFormCommon = { id?: string; name: string; isTemplate: boolean };

function chartDisplayDefaults(): NonNullable<RecordWidgetForm["displayOptions"]> {
  return {
    barColors: [ChartColor.primary1],
    displayType: DisplayType.verticalBarChart,
    reverseXAxis: false,
    reverseYAxis: false,
    useGroupColors: false,
    palette: "accent",
    showLegend: true,
    smoothLine: false,
    showWholePeriod: true,
    showFilters: true,
  };
}

function newSource(typeId: string) {
  return { typeId, filters: [], relationships: [], timeZone: browserTimeZone() };
}

export class WidgetModalStore extends BaseModalStore<WidgetModalForm> {
  public recordTypes: DiscoveredRecordTypes | null;
  private recordSubmission: { payload: string; key: string } | null = null;
  public companyWideWidgets: CompanyWidget[] = [];
  public expandedSection: WidgetModalSection = "config";
  public creationStep: WidgetCreationStep = "choose";
  public isHydrating = false;
  private skipReactions = false;
  private loadGeneration = 0;
  private sessionGeneration = 0;
  private companyWidgetsGeneration = 0;
  private previewGeneration = 0;
  public recordModel: RecordModelView | null | undefined = undefined;
  public recordPreview: ({ key: string } & RecordWidgetPreview) | null = null;
  public calendarPreview: ({ key: string } & CalendarWidgetPreview) | null = null;
  private automaticSourceTypeId: string | null = null;
  public mapPreview: ({ key: string } & MapWidgetPreview) | null = null;
  public recordPreviewLoading = false;
  public recordPreviewFailed = false;
  public scopeRecordHits: RecordSearchHit[] = [];
  private recordModelRequest = 0;
  private recordPreviewRequest = 0;
  private scopeRecordsRequest = 0;

  constructor(rootStore: RootStore, recordTypes: DiscoveredRecordTypes | null = null) {
    super(
      rootStore,
      {
        kind: "chart",
        name: "",
        isTemplate: false,
        expectedRevision: 0,
        idempotencyKey: crypto.randomUUID(),
        displayOptions: chartDisplayDefaults(),
        measure: {
          source: { typeId: "", filters: [], relationships: [] },
          aggregation: "count",
          valueFieldId: null,
          groupBy: null,
          groupLimit: 100,
        },
      },
      undefined,
      { register: false },
    );
    this.recordTypes = recordTypes;

    makeObservable(this, {
      recordTypes: observable.ref,
      setRecordTypes: action,
      companyWideWidgets: observable,
      expandedSection: observable,
      creationStep: observable,
      isHydrating: observable,
      recordModel: observable.ref,
      recordPreview: observable.ref,
      calendarPreview: observable.ref,
      mapPreview: observable.ref,
      recordPreviewLoading: observable,
      recordPreviewFailed: observable,
      scopeRecordHits: observable.ref,
      loadRecordModel: action,
      runRecordPreview: action,
      runCalendarPreview: action,
      runMapPreview: action,
      loadScopeRecords: action,
      recordQueryKey: computed,

      add: action,
      delete: action,
      onSubmit: action,
      loadById: action,
      loadTemplate: action,
      fetchCompanyWidgets: action,
      setExpandedSection: action,
      setCreationStep: action,
      startFromKind: action,
      openWithFilter: action,

      activeTimelineFiltersCount: computed,
      availableKinds: computed,
      calendarDateFieldMissing: computed,
      mapAddressFieldMissing: computed,
      previewGeometry: computed,
    });
  }

  connect = (): (() => void) => {
    const disposers = [
      reaction(
        () => (isRecordWidgetForm(this.form) ? this.form.measure.source.typeId : undefined),
        (typeId, previous) => {
          if (this.skipReactions || !previous || !typeId || typeId === previous || !isRecordWidgetForm(this.form))
            return;
          runInAction(() => {
            if (!isRecordWidgetForm(this.form)) return;
            this.form.measure = {
              ...this.form.measure,
              source: newSource(typeId),
              aggregation: "count",
              valueFieldId: null,
              groupBy: null,
            };
          });
        },
      ),
      reaction(
        () => this.isOpen,
        (isOpen) => {
          if (!isOpen) runInAction(() => this.advanceSession());
        },
      ),
      reaction(
        () => {
          const form = this.form;
          return isRecordCalendarWidgetForm(form)
            ? form.calendarQuery.source.typeId
            : isRecordMapWidgetForm(form)
              ? form.mapQuery.source.typeId
              : undefined;
        },
        (typeId, previous) => {
          if (this.skipReactions || !previous || !typeId || typeId === previous) return;
          runInAction(() => this.resetSourceFields(typeId));
        },
      ),
      reaction(
        () => (this.isOpen ? (recordWidgetSourceTypeId(this.form) ?? null) : null),
        (typeId) => {
          if (typeId) void this.loadRecordModel();
          else {
            runInAction(() => {
              this.recordModelRequest += 1;
              this.recordModel = undefined;
            });
          }
        },
      ),
      reaction(
        () => [this.recordModel, this.isOpen, this.form, this.recordQueryKey],
        () => {
          if (!this.skipReactions) runInAction(() => this.applyFieldDefaults());
        },
        { equals: comparer.shallow },
      ),
      reaction(
        () => [this.form, this.recordQueryKey, this.recordModel?.revision, this.isOpen],
        () =>
          runInAction(() => {
            this.recordPreviewRequest += 1;
            this.recordPreviewLoading = false;
            this.recordPreviewFailed = false;
          }),
        { equals: comparer.shallow },
      ),
      reaction(
        () =>
          this.isOpen && isRecordActivityWidgetForm(this.form)
            ? JSON.stringify(this.form.activityQuery.scope.records)
            : null,
        (key) => {
          if (key && isRecordActivityWidgetForm(this.form))
            void this.loadScopeRecords(this.form.activityQuery.scope.records);
        },
      ),
    ];
    return () => disposers.forEach((dispose) => dispose());
  };

  get recordQueryKey() {
    const form = this.form;
    if (isRecordWidgetForm(form)) return JSON.stringify(form.measure);
    if (isRecordCalendarWidgetForm(form)) return JSON.stringify(form.calendarQuery);
    if (isRecordMapWidgetForm(form)) return JSON.stringify(form.mapQuery);
    return null;
  }

  loadRecordModel = async () => {
    const request = ++this.recordModelRequest;
    this.recordModel = undefined;
    try {
      const model = await actionData(getRecordModelAction());
      runInAction(() => {
        if (request === this.recordModelRequest) this.recordModel = model;
      });
    } catch (error) {
      if (notifyIfWorkspaceChanged(error) || request !== this.recordModelRequest) return;
      captureApplicationError(error);
      runInAction(() => {
        this.recordModel = null;
      });
    }
  };

  runRecordPreview = async () => {
    const form = this.form;
    if (!isRecordWidgetForm(form)) return;
    const parsed = RecordMeasureSchema.safeParse(form.measure);
    await this.runQueryPreview(
      JSON.stringify(form.measure),
      parsed.success ? () => previewRecordWidgetAction(parsed.data) : null,
      (preview) => preview.result.schemaRevision,
      (key, preview) => {
        this.recordPreview = { key, ...preview };
      },
    );
  };

  runCalendarPreview = async () => {
    const form = this.form;
    if (!isRecordCalendarWidgetForm(form)) return;
    const parsed = CalendarWidgetQuerySchema.safeParse(form.calendarQuery);
    await this.runQueryPreview(
      JSON.stringify(form.calendarQuery),
      parsed.success ? () => previewCalendarWidgetAction(parsed.data) : null,
      (preview) => preview.data.schemaRevision,
      (key, preview) => {
        this.calendarPreview = { key, ...preview };
      },
    );
  };

  runMapPreview = async () => {
    const form = this.form;
    if (!isRecordMapWidgetForm(form)) return;
    const parsed = MapWidgetQuerySchema.safeParse(form.mapQuery);
    await this.runQueryPreview(
      JSON.stringify(form.mapQuery),
      parsed.success ? () => previewMapWidgetAction(parsed.data) : null,
      (preview) => preview.data.schemaRevision,
      (key, preview) => {
        this.mapPreview = { key, ...preview };
      },
    );
  };

  private runQueryPreview = async <T>(
    previewed: string,
    call: (() => Promise<ActionOutcome<T>>) | null,
    revisionOf: (preview: T) => number,
    apply: (key: string, preview: T) => void,
  ) => {
    const request = ++this.recordPreviewRequest;
    const isCurrent = () => request === this.recordPreviewRequest;
    this.recordPreviewLoading = true;
    this.recordPreviewFailed = false;
    try {
      if (!call) {
        runInAction(() => {
          this.recordPreviewFailed = true;
        });
        return;
      }
      const result = await this.runPreview(call);
      if (!result || !isCurrent()) return;
      if (!result.ok) {
        if (notifyIfWorkspaceChanged(result)) return;
        runInAction(() => {
          this.recordPreviewFailed = true;
        });
        return;
      }
      const revision = revisionOf(result.data);
      if (this.recordModel && revision !== this.recordModel.revision) {
        void this.loadRecordModel();
        return;
      }
      runInAction(() => apply(previewed, result.data));
      if (this.hasUnsavedChanges) this.onChange("expectedRevision", revision);
    } catch (error) {
      if (notifyIfWorkspaceChanged(error) || !isCurrent()) return;
      reportApplicationError(error);
      runInAction(() => {
        this.recordPreviewFailed = true;
      });
    } finally {
      runInAction(() => {
        if (isCurrent()) this.recordPreviewLoading = false;
      });
    }
  };

  loadScopeRecords = async (refs: RecordActivityWidgetForm["activityQuery"]["scope"]["records"]) => {
    const request = ++this.scopeRecordsRequest;
    if (refs.length === 0) {
      this.scopeRecordHits = [];
      return;
    }
    try {
      const result = await resolveSearchReferencesAction({ refs: toJS(refs) });
      if (notifyIfWorkspaceChanged(result)) return;
      runInAction(() => {
        if (request === this.scopeRecordsRequest && result.ok) this.scopeRecordHits = result.data.results;
      });
    } catch (error) {
      if (request === this.scopeRecordsRequest) reportApplicationError(error);
    }
  };
  get activeTimelineFiltersCount() {
    return isRecordActivityWidgetForm(this.form) ? recordActivityFilterCount(this.form.activityQuery) : 0;
  }
  get calendarDateFieldMissing() {
    const form = this.form;
    return (
      isRecordCalendarWidgetForm(form) &&
      Boolean(this.recordModel) &&
      calendarDateFieldsOf(this.recordModel, form.calendarQuery.source.typeId).length === 0
    );
  }

  get mapAddressFieldMissing() {
    const form = this.form;
    return (
      isRecordMapWidgetForm(form) &&
      Boolean(this.recordModel) &&
      mapAddressFieldsOf(this.recordModel, form.mapQuery.source.typeId).length === 0
    );
  }

  get previewGeometry(): WidgetLayoutGeometry {
    const displayType = isRecordWidgetForm(this.form) ? this.form.displayOptions.displayType : undefined;
    if (this.form.id) {
      const saved = this.rootStore.widgetsStore.layouts.lg?.find((item) => item.i === this.form.id);
      return widgetLayoutGeometry(this.form.kind, GRID_COLS.lg, saved, displayType);
    }
    return widgetLayoutGeometry(
      this.form.kind,
      GRID_COLS.lg,
      widgetDefaultSize(this.form.kind, displayType),
      displayType,
    );
  }

  get availableKinds() {
    const kinds: WidgetKind[] = [];
    if (this.recordTypes?.types.some(isReadableRecordType))
      kinds.push(WidgetKind.chart, WidgetKind.calendar, WidgetKind.map);
    if (
      this.recordTypes &&
      (this.rootStore.userStore.canAccess(Resource.activityLog) ||
        this.rootStore.userStore.canAccess(Resource.inboxMessages))
    )
      kinds.push(WidgetKind.activityTimeline);
    return kinds;
  }

  startFromKind = (kind: WidgetKind, options: WidgetStartOptions = {}) => {
    if (this.form.id || !this.availableKinds.includes(kind)) return;

    this.invalidateLoads();
    this.withSuppressedReactions(() => {
      this.expandedSection = "config";
      const form = this.buildNewForm(kind, options.activityName, options.calendarLayout);
      this.replaceForm(
        isRecordWidgetForm(form) && options.displayType
          ? { ...form, displayOptions: { ...form.displayOptions, displayType: options.displayType } }
          : form,
      );
    });
    this.creationStep = "configure";
  };

  setExpandedSection = (section: string) => {
    this.expandedSection = (section as WidgetModalSection) || "config";
  };

  setCreationStep = (step: WidgetCreationStep) => {
    if (this.form.id) return;
    this.creationStep = step;
  };

  openWithFilter = (id: string, section: WidgetModalSection) => {
    this.expandedSection = section;
    return this.loadById(id);
  };

  add = (defaultActivityName?: string) => {
    this.expandedSection = "config";
    this.creationStep = "choose";

    const defaultKind = this.availableKinds[0];
    if (!defaultKind) return;

    this.advanceSession();
    this.withSuppressedReactions(() => {
      this.replaceForm(this.buildNewForm(defaultKind, defaultActivityName));
    });

    this.open();

    void this.fetchCompanyWidgets().catch(reportApplicationError);
  };

  fetchCompanyWidgets = async () => {
    if (this.form.id) return;

    const session = this.sessionGeneration;
    const generation = ++this.companyWidgetsGeneration;
    const result = await getCompanyWidgetsAction();
    if (notifyIfWorkspaceChanged(result)) return;
    if (
      result.ok &&
      generation === this.companyWidgetsGeneration &&
      session === this.sessionGeneration &&
      this.isOpen &&
      !this.form.id
    ) {
      runInAction(() => {
        this.companyWideWidgets = result.data.widgets.filter((widget) => this.availableKinds.includes(widget.kind));
      });
    }
  };

  delete = async () => {
    if (this.isLoading || !this.form.id) return false;

    const session = this.sessionGeneration;
    const id = this.form.id;
    this.setIsLoading(true);

    try {
      const res = await deleteWidgetAction({ id });
      if (!res.ok) {
        if (session === this.sessionGeneration && this.isOpen) toastZodErrorTree(res.error);
        return false;
      }

      await this.rootStore.widgetsStore.removeItem(res.data.id);
      if (session === this.sessionGeneration && this.isOpen) this.close();
      return { trashBatchId: res.data.trashBatchId };
    } finally {
      if (session === this.sessionGeneration) this.setIsLoading(false);
    }
  };

  loadById = async (id: string) => {
    this.advanceSession();
    const generation = ++this.loadGeneration;
    this.setIsLoading(true);
    const cached = this.rootStore.widgetsStore.items.find((widget) => widget.id === id);
    if (cached) this.hydrateWidget(cached, false);
    runInAction(() => {
      this.isHydrating = true;
    });
    this.open();
    this.creationStep = "configure";

    try {
      const widget = await actionDataOrNull(getWidgetByIdAction({ id }));

      if (generation !== this.loadGeneration || !this.isOpen) return;

      if (!widget) {
        this.close();
        return;
      }

      this.hydrateWidget(widget, false);
    } finally {
      if (generation === this.loadGeneration) {
        runInAction(() => {
          this.setIsLoading(false);
          this.isHydrating = false;
        });
      }
    }
  };

  loadTemplate = async (widgetId: string): Promise<boolean> => {
    const generation = ++this.loadGeneration;
    this.setIsLoading(true);
    runInAction(() => {
      this.isHydrating = true;
    });

    try {
      const widget = await actionDataOrNull(getWidgetByIdAction({ id: widgetId }));

      if (generation !== this.loadGeneration || !this.isOpen) return false;
      if (!widget || !this.availableKinds.includes(widget.kind)) return false;

      this.hydrateWidget(widget, true);

      runInAction(() => {
        this.creationStep = "configure";
      });
      return true;
    } finally {
      if (generation === this.loadGeneration) {
        runInAction(() => {
          this.setIsLoading(false);
          this.isHydrating = false;
        });
      }
    }
  };

  setRecordTypes = (types: DiscoveredRecordTypes) => {
    this.recordTypes = types;
  };

  private submissionKey(input: object) {
    const payload = JSON.stringify(input);
    if (this.recordSubmission?.payload !== payload) this.recordSubmission = { payload, key: crypto.randomUUID() };
    return this.recordSubmission.key;
  }

  private targetView(id: string | undefined) {
    if (id) return {};
    const viewKey = this.rootStore.widgetsStore.activeViewKey;
    return { viewId: viewKey === ALL_VIEW_KEY ? null : viewKey };
  }

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (this.isLoading) return;
    const error = this.t("Common.errors.mustNotBeBlank");
    const named = z.object({ name: z.string().trim().min(1, { error }) }).safeParse(this.form);
    if (!named.success) {
      this.setError(z.treeifyError(named.error));
      return;
    }
    const session = this.sessionGeneration;
    this.setIsLoading(true);

    const form = toJS(this.form);
    const current = () => session === this.sessionGeneration && this.isOpen;
    try {
      const input = { ...omit(form, ["kind", "idempotencyKey"]), ...this.targetView(form.id) };
      const result = await this.saveForm(form, { ...input, idempotencyKey: this.submissionKey(input) });
      if (!result) return;
      if (!result.ok) {
        if (current()) this.setError(result.error);
        return;
      }
      if (current()) this.hydrateWidget(result.data, false);
      await this.rootStore.widgetsStore.refresh();
      if (current()) this.close();
    } finally {
      if (session === this.sessionGeneration) this.setIsLoading(false);
    }
  };

  private saveForm = (form: WidgetModalForm, input: object) => {
    if (isRecordActivityWidgetForm(form))
      return this.saveValidated(RecordActivityWidgetInputSchema, input, upsertRecordActivityWidgetAction);
    if (isRecordCalendarWidgetForm(form))
      return this.saveValidated(RecordCalendarWidgetInputSchema, input, upsertRecordCalendarWidgetAction);
    if (isRecordMapWidgetForm(form))
      return this.saveValidated(RecordMapWidgetInputSchema, input, upsertRecordMapWidgetAction);
    return this.saveValidated(RecordWidgetInputSchema, input, upsertRecordWidgetAction);
  };

  private saveValidated = <Schema extends z.ZodType, Result>(
    schema: Schema,
    input: object,
    save: (data: z.output<Schema>) => Promise<Result>,
  ): Promise<Result | null> => {
    const parsed = parseInWords(schema, input, this.t);
    if (parsed.success) return save(parsed.data);
    this.setError(z.treeifyError(parsed.error));
    return Promise.resolve(null);
  };
  runPreview = async <T>(run: () => Promise<T>): Promise<T | undefined> => {
    if (!this.isOpen) return undefined;
    const session = this.sessionGeneration;
    const generation = ++this.previewGeneration;
    const form = this.form;
    const query = this.previewQuery();
    const isCurrent = () =>
      this.isOpen &&
      session === this.sessionGeneration &&
      generation === this.previewGeneration &&
      form === this.form &&
      query === this.previewQuery();
    try {
      const result = await run();
      return isCurrent() ? result : undefined;
    } catch (error) {
      if (isCurrent()) throw error;
      return undefined;
    }
  };

  private previewQuery = () =>
    isRecordActivityWidgetForm(this.form) ? JSON.stringify(this.form.activityQuery) : (this.recordQueryKey ?? "null");

  private readableTypeIds = () =>
    (this.recordTypes?.types ?? [])
      .filter((type) => !type.embedded && isReadableRecordType(type))
      .map((type) => type.id);

  private resetSourceFields = (typeId: string) => {
    const form = this.form;
    const source = newSource(typeId);
    if (isRecordCalendarWidgetForm(form)) {
      form.calendarQuery = {
        ...form.calendarQuery,
        source: { ...source, timeZone: form.calendarQuery.timeZone },
        dateFieldId: calendarDateFieldsOf(this.recordModel, typeId)[0]?.id ?? "",
        amountFieldId: null,
        aggregation: "count",
      };
    }
    if (isRecordMapWidgetForm(form)) {
      form.mapQuery = {
        ...form.mapQuery,
        source,
        addressFieldId: mapAddressFieldsOf(this.recordModel, typeId)[0]?.id ?? "",
        colorFieldId: null,
        sizeFieldId: null,
        detailFieldId: null,
      };
    }
  };

  private applyFieldDefaults = () => {
    const model = this.recordModel;
    const form = this.form;
    if (!model || !this.isOpen) return;
    const query = isRecordCalendarWidgetForm(form)
      ? {
          typeId: form.calendarQuery.source.typeId,
          fieldId: form.calendarQuery.dateFieldId,
          fieldsOf: calendarDateFieldsOf,
        }
      : isRecordMapWidgetForm(form)
        ? { typeId: form.mapQuery.source.typeId, fieldId: form.mapQuery.addressFieldId, fieldsOf: mapAddressFieldsOf }
        : null;
    if (!query || query.fieldId) return;
    const pristine = !form.id && !this.hasUnsavedChanges;
    const automaticSource = !form.id && query.typeId === this.automaticSourceTypeId;
    const typeId =
      query.fieldsOf(model, query.typeId).length > 0 || !automaticSource
        ? query.typeId
        : (this.readableTypeIds().find((candidate) => query.fieldsOf(model, candidate).length > 0) ?? query.typeId);
    if (query.fieldsOf(model, typeId).length === 0) return;
    if (typeId !== query.typeId) {
      this.automaticSourceTypeId = typeId;
      this.resetSourceFields(typeId);
    } else if (isRecordCalendarWidgetForm(form))
      form.calendarQuery = { ...form.calendarQuery, dateFieldId: calendarDateFieldsOf(model, typeId)[0].id };
    else if (isRecordMapWidgetForm(form))
      form.mapQuery = { ...form.mapQuery, addressFieldId: mapAddressFieldsOf(model, typeId)[0].id };
    if (pristine) this.savedState = cloneDeep(this.form);
    else if (automaticSource && this.savedState) {
      const current = this.form;
      const query = isRecordCalendarWidgetForm(current)
        ? { calendarQuery: cloneDeep(current.calendarQuery) }
        : isRecordMapWidgetForm(current)
          ? { mapQuery: cloneDeep(current.mapQuery) }
          : {};
      this.savedState = { ...this.savedState, ...query } as WidgetModalForm;
    }
  };

  private buildNewForm = (
    kind: WidgetKind,
    defaultActivityName?: string,
    calendarLayout: CalendarWidgetLayout = "upcoming",
  ): WidgetModalForm => {
    const common = {
      name: "",
      isTemplate: false,
      expectedRevision: this.recordTypes?.schemaRevision ?? 0,
      idempotencyKey: crypto.randomUUID(),
    };
    if (kind === WidgetKind.activityTimeline) {
      return {
        ...common,
        kind,
        name: defaultActivityName ?? "",
        displayOptions: { showFilters: true },
        activityQuery: { scope: { typeIds: [], records: [] }, kinds: [...ACTIVITY_KINDS], filters: [] },
      };
    }
    const type = this.recordTypes?.types.find(isReadableRecordType);
    if (kind === WidgetKind.calendar || kind === WidgetKind.map) {
      const typeId = this.readableTypeIds()[0] ?? type?.id ?? "";
      this.automaticSourceTypeId = typeId;
      const source = newSource(typeId);
      const fieldsOf = kind === WidgetKind.calendar ? calendarDateFieldsOf : mapAddressFieldsOf;
      const fieldId = fieldsOf(this.recordModel, typeId)[0]?.id ?? "";
      return kind === WidgetKind.calendar
        ? {
            ...common,
            kind,
            displayOptions: { showFilters: true },
            calendarQuery: {
              source,
              dateFieldId: fieldId,
              layout: calendarLayout,
              timeZone: browserTimeZone(),
              days: CALENDAR_WIDGET_DEFAULT_DAYS,
              showOverdue: true,
              amountFieldId: null,
              aggregation: "count",
            },
          }
        : {
            ...common,
            kind,
            displayOptions: { showFilters: true },
            mapQuery: { source, addressFieldId: fieldId, colorFieldId: null, sizeFieldId: null, detailFieldId: null },
          };
    }
    return {
      ...common,
      kind: "chart",
      displayOptions: chartDisplayDefaults(),
      measure: {
        source: newSource(type?.id ?? ""),
        aggregation: "count",
        valueFieldId: null,
        groupBy: null,
        groupLimit: 100,
      },
    };
  };

  private buildFormFromWidget = (widget: WidgetDto, asTemplate: boolean): { form: WidgetModalForm } => {
    const common: Partial<WidgetFormCommon> = {
      id: asTemplate ? undefined : widget.id,
      name: widget.name,
      isTemplate: asTemplate ? false : widget.isTemplate,
    };

    if (isRecordActivityWidget(widget)) {
      return {
        form: {
          kind: "activityTimeline",
          ...common,
          name: widget.name,
          isTemplate: common.isTemplate ?? false,
          expectedVersion: asTemplate ? undefined : widget.version,
          expectedRevision: widget.schemaRevision,
          idempotencyKey: crypto.randomUUID(),
          activityQuery: cloneDeep(widget.activityQuery),
          displayOptions: cloneDeep(widget.displayOptions),
        },
      };
    }
    const ownTimeZone = browserTimeZone();
    if (isRecordCalendarWidget(widget)) {
      const timeZone = asTemplate ? ownTimeZone : widget.calendarQuery.timeZone;
      return {
        form: {
          kind: "calendar",
          ...common,
          name: widget.name,
          isTemplate: common.isTemplate ?? false,
          expectedVersion: asTemplate ? undefined : widget.version,
          expectedRevision: widget.data?.schemaRevision ?? this.recordTypes?.schemaRevision ?? 0,
          idempotencyKey: crypto.randomUUID(),
          calendarQuery: { ...withSourceTimeZone(cloneDeep(widget.calendarQuery), timeZone), timeZone },
          displayOptions: cloneDeep(widget.displayOptions),
        },
      };
    }
    if (isRecordMapWidget(widget)) {
      const timeZone = (asTemplate ? null : widget.mapQuery.source.timeZone) ?? ownTimeZone;
      return {
        form: {
          kind: "map",
          ...common,
          name: widget.name,
          isTemplate: common.isTemplate ?? false,
          expectedVersion: asTemplate ? undefined : widget.version,
          expectedRevision: widget.data?.schemaRevision ?? this.recordTypes?.schemaRevision ?? 0,
          idempotencyKey: crypto.randomUUID(),
          mapQuery: withSourceTimeZone(cloneDeep(widget.mapQuery), timeZone),
          displayOptions: cloneDeep(widget.displayOptions),
        },
      };
    }
    if (isRecordWidget(widget)) {
      const timeZone = (asTemplate ? null : widget.measure.source.timeZone) ?? ownTimeZone;
      const measure = withSourceTimeZone(cloneDeep(widget.measure), timeZone);
      const { groupBy } = measure;
      if (groupBy?.dateInterval && (asTemplate || !groupBy.timeZone)) groupBy.timeZone = timeZone;
      return {
        form: {
          kind: "chart",
          ...common,
          name: widget.name,
          isTemplate: common.isTemplate ?? false,
          expectedVersion: asTemplate ? undefined : widget.version,
          expectedRevision: widget.data?.schemaRevision ?? this.recordTypes?.schemaRevision ?? 0,
          idempotencyKey: crypto.randomUUID(),
          measure,
          displayOptions: {
            ...cloneDeep(widget.displayOptions),
            useGroupColors: widgetUsesGroupColors(widget.displayOptions),
          },
        },
      };
    }
    throw new Error("Unsupported widget kind");
  };

  private hydrateWidget = (widget: WidgetDto, asTemplate: boolean) => {
    const hydrated = this.buildFormFromWidget(widget, asTemplate);
    this.withSuppressedReactions(() => {
      runInAction(() => {
        this.replaceForm(hydrated.form);
      });
    });
  };

  private replaceForm = (form: WidgetModalForm) => {
    this.initializeGroupFilter(form);
    this.error = undefined;
    this.form = form;
    this.savedState = cloneDeep(form);
  };

  protected override afterChange(id: string): void {
    if (/^(?:measure|activityQuery|calendarQuery|mapQuery)(?:\.|$)/.test(id)) this.previewGeneration += 1;
    if (id === "measure.groupBy") this.initializeGroupFilter(this.form);
  }

  private initializeGroupFilter(form: WidgetModalForm): void {
    if (isRecordWidgetForm(form) && form.measure.groupBy)
      form.measure.groupBy.filter ??= { filters: [], relationships: [] };
  }

  private withSuppressedReactions = <T>(callback: () => T): T => {
    const wasSuppressed = this.skipReactions;
    this.skipReactions = true;
    try {
      return callback();
    } finally {
      this.skipReactions = wasSuppressed;
    }
  };

  private invalidateLoads = () => {
    this.loadGeneration += 1;
    this.skipReactions = false;
    this.isHydrating = false;
    this.setIsLoading(false);
  };

  private advanceSession = () => {
    this.sessionGeneration += 1;
    this.recordPreview = null;
    this.calendarPreview = null;
    this.mapPreview = null;
    this.recordSubmission = null;
    this.companyWidgetsGeneration += 1;
    this.invalidateLoads();
  };
}
