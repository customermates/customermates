import { CONFIGURATION_CONSUMER_PAGE } from "@/features/records/record.repo";
import deepEqual from "fast-deep-equal";
import { recordJson } from "@/features/records/record-storage";
import type { DeleteWidgetRepo } from "./delete-widget.repo";
import type { FindWidgetsByIdsRepo } from "@/core/validation/validators/find-widgets-by-ids.repo";
import type { GetCompanyWidgetsRepo } from "./get-company-widgets.repo";
import type { GetWidgetByIdRepo } from "./get-widget-by-id.repo";
import type { GetWidgetsRepo } from "./get-widgets.repo";
import type { FindOwnedWidgetKindRepo } from "./find-owned-widget-kind.repo";
import { RecordActivityWidgetDtoSchema } from "./record-activity-widget.schema";
import { CALENDAR_WIDGET_LAYOUTS, RecordCalendarWidgetDtoSchema } from "./record-calendar-widget.schema";
import { RecordMapWidgetDtoSchema } from "./record-map-widget.schema";
import { RecordWidgetDtoSchema } from "./record-widget.schema";
import type { UpdateWidgetLayoutsRepo, WidgetLayoutTarget, WidgetLayoutWrite } from "./update-widget-layouts.repo";
import type { SavedWidgetLayout } from "./update-widget-layouts.interactor";
import type { WidgetPlacementRow } from "./widget-placement";
import { listWidgetPlacements } from "./widget-placement";
import { sharedWithViewerWhere } from "@/features/data-view/shared-view-where";
import { WidgetLayoutSchema } from "./widget-display.schema";
import type {
  RecordWidgetConfigurationRepo,
  RecordWidgetConfigurationRow,
  RecordWidgetQueryKind,
} from "./record-widget-configuration.repo";
import type { ViewWidgetPurgeRepo } from "./view-widget-purge.repo";
import type { CopyViewWidgetsRepo } from "./copy-view-widgets.repo";
import type { SavedRecordActivityWidgetInput } from "./record-activity-widget.schema";
import type { SavedRecordCalendarWidgetInput } from "./record-calendar-widget.schema";
import type { SavedRecordMapWidgetInput } from "./record-map-widget.schema";
import type { SavedRecordWidgetInput } from "./record-widget.schema";
import type { WidgetLayout } from "./widget-display.schema";
import type {
  RecordWidgetKind,
  RecordWidgetStoreRepo,
  SavedRecordWidgetOf,
  StoredRecordWidgetOf,
  StoredWidget,
} from "./record-widget-store.repo";

import { Prisma, WidgetKind } from "@/generated/prisma";

import { TenantRepository } from "@/core/base/tenant-repository";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { LIVE_WIDGET } from "./live-widget";
import { withSourceTimeZone } from "./widget-source-time-zone";

type OwnedWidgetWrite = {
  id: string;
  update: { expectedVersion: number | undefined } | null;
  data: {
    name: string;
    kind: WidgetKind;
    measure?: Prisma.InputJsonValue;
    activityQuery?: Prisma.InputJsonValue;
    calendarQuery?: Prisma.InputJsonValue;
    mapQuery?: Prisma.InputJsonValue;
    displayOptions: Prisma.InputJsonValue;
    isTemplate: boolean;
    viewId: string | null;
    layout?: Prisma.InputJsonValue;
  };
};

const STORED_RECORD_WIDGET = {
  chart: RecordWidgetDtoSchema.omit({ data: true, status: true, groupOptions: true, decimalPlaces: true })
    .strip()
    .transform(({ measure, ...widget }) => ({
      ...widget,
      measure: withSourceTimeZone(measure, measure.source.timeZone ?? measure.groupBy?.timeZone),
    })),
  activityTimeline: RecordActivityWidgetDtoSchema.omit({ schemaRevision: true, data: true, status: true }).strip(),
  calendar: RecordCalendarWidgetDtoSchema.omit({ data: true, status: true, fields: true })
    .strip()
    .transform(({ calendarQuery, ...widget }) => ({
      ...widget,
      calendarQuery: withSourceTimeZone(calendarQuery, calendarQuery.source.timeZone ?? calendarQuery.timeZone),
    })),
  map: RecordMapWidgetDtoSchema.omit({ data: true, status: true, fields: true }).strip(),
};

const RECORD_WIDGET_WHERE = {
  chart: { kind: WidgetKind.chart, measure: { not: Prisma.AnyNull } },
  activityTimeline: { kind: WidgetKind.activityTimeline, activityQuery: { not: Prisma.AnyNull } },
  calendar: { kind: WidgetKind.calendar, calendarQuery: { not: Prisma.AnyNull } },
  map: { kind: WidgetKind.map, mapQuery: { not: Prisma.AnyNull } },
} satisfies Record<RecordWidgetKind, Prisma.WidgetWhereInput>;

export class PrismaWidgetRepo
  extends TenantRepository
  implements
    GetWidgetsRepo,
    DeleteWidgetRepo,
    GetCompanyWidgetsRepo,
    GetWidgetByIdRepo,
    UpdateWidgetLayoutsRepo,
    FindWidgetsByIdsRepo,
    RecordWidgetConfigurationRepo,
    ViewWidgetPurgeRepo,
    CopyViewWidgetsRepo,
    FindOwnedWidgetKindRepo,
    RecordWidgetStoreRepo
{
  constructor(private readonly scopedCompanyId?: string) {
    super();
  }

  override get companyId(): string {
    return this.scopedCompanyId ?? super.companyId;
  }

  private get dtoSelect() {
    return {
      id: true,
      userId: true,
      companyId: true,
      name: true,
      kind: true,
      measure: true,
      activityQuery: true,
      calendarQuery: true,
      mapQuery: true,
      version: true,
      displayOptions: true,
      layout: true,
      viewId: true,
      isTemplate: true,
      createdAt: true,
      updatedAt: true,
    } as const;
  }

  private storedWidget(row: Prisma.WidgetGetPayload<{ select: PrismaWidgetRepo["dtoSelect"] }>): StoredWidget {
    if (row.kind === WidgetKind.activityTimeline && row.activityQuery)
      return { kind: "activityTimeline", widget: this.storedRecordWidget("activityTimeline", row) };
    if (row.kind === WidgetKind.calendar && row.calendarQuery)
      return { kind: "calendar", widget: this.storedRecordWidget("calendar", row) };
    if (row.kind === WidgetKind.map && row.mapQuery)
      return { kind: "map", widget: this.storedRecordWidget("map", row) };
    if (row.measure !== null && row.measure !== undefined)
      return { kind: "chart", widget: this.storedRecordWidget("chart", row) };
    throw new Error(`Widget ${row.id} has no record definition`);
  }

  async getWidgets(viewId?: string | null) {
    const { id: userId, companyId } = this.user;
    const rows = await this.prisma.widget.findMany({
      where: {
        userId,
        companyId,
        ...(viewId === undefined ? {} : { viewId }),
        ...LIVE_WIDGET,
      },
      select: this.dtoSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map((row) => this.storedWidget(row));
  }

  async getSharedViewWidgets(viewId: string) {
    const { companyId } = this.user;
    const view = await this.prisma.dataView.findFirst({
      where: { id: viewId, companyId, deletedAt: null, ...sharedWithViewerWhere(this.user) },
      select: { userId: true },
    });
    if (!view) return [];
    const rows = await this.prisma.widget.findMany({
      where: { companyId, viewId, userId: view.userId, ...LIVE_WIDGET },
      select: this.dtoSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map((row) => this.storedWidget(row));
  }

  @Transaction
  async copyViewWidgets(sourceViewId: string | null, targetViewId: string) {
    const { id: userId, companyId } = this.user;
    const [source, target] = await Promise.all([
      sourceViewId === null
        ? Promise.resolve({ userId })
        : this.prisma.dataView.findFirst({
            where: { id: sourceViewId, companyId, deletedAt: null },
            select: { userId: true },
          }),
      this.prisma.dataView.findFirst({
        where: { id: targetViewId, companyId, userId, deletedAt: null },
        select: { id: true },
      }),
    ]);
    if (!source || !target) return 0;
    const rows = await this.prisma.widget.findMany({
      where: { companyId, viewId: sourceViewId, userId: source.userId, ...LIVE_WIDGET },
      select: {
        name: true,
        kind: true,
        measure: true,
        activityQuery: true,
        calendarQuery: true,
        mapQuery: true,
        displayOptions: true,
        layout: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (rows.length === 0) return 0;
    const json = (value: Prisma.JsonValue) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));
    await this.prisma.widget.createMany({
      data: rows.map((row) => ({
        companyId,
        userId,
        viewId: targetViewId,
        name: row.name,
        kind: row.kind,
        measure: json(row.measure),
        activityQuery: json(row.activityQuery),
        calendarQuery: json(row.calendarQuery),
        mapQuery: json(row.mapQuery),
        displayOptions: json(row.displayOptions),
        layout: json(row.layout),
      })),
    });
    return rows.length;
  }

  @Transaction
  async trashWidget(id: string) {
    const { id: userId, companyId } = this.user;
    const widget = await this.prisma.widget.findFirst({
      where: { id, companyId, userId, ...LIVE_WIDGET },
      select: { name: true },
    });
    if (!widget) return null;
    await this.prisma.widget.updateMany({ where: { id, companyId, userId }, data: { deletedAt: new Date() } });
    return widget;
  }

  async restoreTrashed(ids: string[]) {
    const rows = await this.prisma.widget.findMany({
      where: { id: { in: ids }, companyId: this.companyId, deletedAt: { not: null } },
      select: { id: true },
    });
    const restored = rows.map((row) => row.id);
    await this.prisma.widget.updateMany({
      where: { id: { in: restored }, companyId: this.companyId },
      data: { deletedAt: null },
    });
    return restored;
  }

  async trashCompanyWide(companyId: string, id: string) {
    const widget = await this.prisma.widget.findFirst({
      where: { companyId, id, deletedAt: null },
      select: { name: true, userId: true },
    });
    if (!widget) return null;
    await this.prisma.widget.updateMany({ where: { companyId, id, deletedAt: null }, data: { deletedAt: new Date() } });
    return widget;
  }

  async purgeTrashed(ids: string[]) {
    await this.prisma.widget.deleteMany({
      where: { id: { in: ids }, companyId: this.companyId, deletedAt: { not: null } },
    });
  }

  async widgetsOnTrashedViews(ids: string[]) {
    const rows = await this.prisma.widget.findMany({
      where: { id: { in: ids }, companyId: this.companyId, view: { is: { deletedAt: { not: null } } } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async findTrashedWidgets(ids: string[]): Promise<StoredWidget[]> {
    const rows = await this.prisma.widget.findMany({
      where: { companyId: this.companyId, id: { in: ids }, deletedAt: { not: null } },
      select: this.dtoSelect,
    });
    return rows.map((row) => this.storedWidget(row));
  }

  async findIds(ids: Set<string>) {
    if (ids.size === 0) return new Set<string>();

    const { id: userId, companyId } = this.user;

    const widgets = await this.prisma.widget.findMany({
      where: { id: { in: Array.from(ids) }, companyId, userId, ...LIVE_WIDGET },
      select: { id: true },
    });

    return new Set(widgets.map((widget) => widget.id));
  }

  async getCompanyWidgets() {
    const { companyId } = this.user;

    const widgets = await this.prisma.widget.findMany({
      where: {
        companyId,
        isTemplate: true,
        ...LIVE_WIDGET,
      },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: {
        name: "asc",
      },
    });

    return widgets.map((widget) => ({
      id: widget.id,
      kind: widget.kind,
      calendarLayout:
        CALENDAR_WIDGET_LAYOUTS.find(
          (layout) => layout === (widget.calendarQuery as { layout?: unknown } | null)?.layout,
        ) ?? null,
      name: widget.name,
      firstName: widget.user.firstName,
      lastName: widget.user.lastName,
      avatarUrl: widget.user.avatarUrl,
    }));
  }

  async findReadableWidget(id: string): Promise<StoredWidget | null> {
    const row = await this.prisma.widget.findFirst({
      where: { id, companyId: this.companyId, OR: [{ userId: this.userId }, { isTemplate: true }], ...LIVE_WIDGET },
    });
    if (!row) return null;
    const query = {
      chart: row.measure,
      activityTimeline: row.activityQuery,
      calendar: row.calendarQuery,
      map: row.mapQuery,
    };
    return query[row.kind] === null
      ? null
      : ({ kind: row.kind, widget: this.storedRecordWidget(row.kind, row) } as StoredWidget);
  }

  async findOwnedWidgetKind(id: string): Promise<WidgetKind | null> {
    const row = await this.prisma.widget.findFirst({
      where: { id, companyId: this.companyId, userId: this.user.id, ...LIVE_WIDGET },
      select: { kind: true },
    });
    return row?.kind ?? null;
  }

  async getWidgetById(id: string) {
    const { id: userId, companyId } = this.user;
    const row = await this.prisma.widget.findFirst({
      where: {
        id,
        companyId,
        OR: [{ userId }, { isTemplate: true }],
        ...LIVE_WIDGET,
      },
      select: this.dtoSelect,
    });
    return row ? this.storedWidget(row) : null;
  }

  @Transaction
  async findLayoutTargets(ids: string[]): Promise<WidgetLayoutTarget[]> {
    if (!ids.length) return [];
    const { id: userId, companyId } = this.user;
    const rows = await this.prisma.widget.findMany({
      where: { companyId, userId, id: { in: ids }, ...LIVE_WIDGET },
      select: { id: true, kind: true, layout: true, version: true, viewId: true },
    });
    return rows.map((row) => {
      const layout = WidgetLayoutSchema.safeParse(row.layout);
      return { ...row, layout: layout.success ? layout.data : null };
    });
  }

  listLayoutPlacements(viewId: string | null): Promise<WidgetPlacementRow[]> {
    const { id: userId, companyId } = this.user;
    return listWidgetPlacements(this.prisma, companyId, userId, viewId);
  }

  async saveWidgetLayouts(writes: WidgetLayoutWrite[]): Promise<SavedWidgetLayout[] | null> {
    const { id: userId, companyId } = this.user;
    const saved: SavedWidgetLayout[] = [];
    for (const write of writes) {
      if (deepEqual(write.current, recordJson(write.layout))) continue;
      const { count } = await this.prisma.widget.updateMany({
        where: { companyId, id: write.id, userId, version: write.expectedVersion, ...LIVE_WIDGET },
        data: { layout: write.layout, version: { increment: 1 } },
      });
      if (count === 0) return null;
      saved.push({ id: write.id, version: write.expectedVersion + 1, layout: write.layout });
    }
    return saved;
  }

  private storedRecordWidget<K extends RecordWidgetKind>(
    kind: K,
    row: { userId: string; viewId: string | null },
  ): StoredRecordWidgetOf[K] {
    return STORED_RECORD_WIDGET[kind].parse({
      ...row,
      viewId: row.userId === this.userId ? row.viewId : null,
    }) as StoredRecordWidgetOf[K];
  }

  async findOwnedRecordWidget<K extends RecordWidgetKind>(kind: K, id: string) {
    const row = await this.prisma.widget.findFirst({
      where: { id, companyId: this.companyId, userId: this.userId, ...LIVE_WIDGET, ...RECORD_WIDGET_WHERE[kind] },
    });
    return row ? this.storedRecordWidget(kind, row) : null;
  }

  async findReadableRecordWidget<K extends RecordWidgetKind>(kind: K, id: string) {
    const row = await this.prisma.widget.findFirst({
      where: {
        id,
        companyId: this.companyId,
        OR: [{ userId: this.userId }, { isTemplate: true }],
        ...LIVE_WIDGET,
        ...RECORD_WIDGET_WHERE[kind],
      },
    });
    return row ? this.storedRecordWidget(kind, row) : null;
  }

  async saveRecordWidget<K extends RecordWidgetKind>(
    kind: K,
    input: SavedRecordWidgetOf[K],
    id: string,
    viewId: string | null,
    layout?: WidgetLayout,
  ) {
    const definition = this.widgetDefinition(kind, input);
    const row = await this.saveOwnedWidget({
      id,
      update: input.id ? { expectedVersion: input.expectedVersion } : null,
      data: {
        name: input.name,
        ...definition,
        displayOptions: recordJson(input.displayOptions),
        isTemplate: input.isTemplate,
        viewId,
        ...(layout ? { layout: recordJson(layout) } : {}),
      },
    });
    return this.storedRecordWidget(kind, row);
  }

  private widgetDefinition<K extends RecordWidgetKind>(kind: K, input: SavedRecordWidgetOf[K]) {
    if (kind === "activityTimeline") {
      return {
        kind: WidgetKind.activityTimeline,
        activityQuery: recordJson((input as SavedRecordActivityWidgetInput).activityQuery),
      };
    }
    if (kind === "calendar") {
      return {
        kind: WidgetKind.calendar,
        calendarQuery: recordJson((input as SavedRecordCalendarWidgetInput).calendarQuery),
      };
    }
    if (kind === "map")
      return { kind: WidgetKind.map, mapQuery: recordJson((input as SavedRecordMapWidgetInput).mapQuery) };
    return { kind: WidgetKind.chart, measure: recordJson((input as SavedRecordWidgetInput).measure) };
  }

  private async saveOwnedWidget({ id, update, data }: OwnedWidgetWrite) {
    const { companyId, userId } = this;
    return update
      ? this.prisma.widget.update({
          where: { id, companyId, userId, version: update.expectedVersion, deletedAt: null },
          data: { ...data, version: { increment: 1 } },
        })
      : this.prisma.widget.create({ data: { ...data, id, companyId, userId } });
  }

  async purgeOnTrashedViewsCompanyWide(companyId: string, viewIds: string[]): Promise<void> {
    await this.prisma.widget.deleteMany({
      where: { companyId, viewId: { in: viewIds }, view: { is: { deletedAt: { not: null } } } },
    });
  }

  async getActivityQueriesCompanyWide(companyId: string, afterId?: string): Promise<RecordWidgetConfigurationRow[]> {
    const rows = await this.prisma.widget.findMany({
      where: { companyId, activityQuery: { not: Prisma.AnyNull }, ...(afterId ? { id: { gt: afterId } } : {}) },
      select: { id: true, name: true, activityQuery: true, deletedAt: true, view: { select: { deletedAt: true } } },
      orderBy: { id: "asc" },
      take: CONFIGURATION_CONSUMER_PAGE,
    });
    return rows.map(({ activityQuery, ...row }) => ({ ...row, definition: activityQuery }));
  }

  async getMeasuresCompanyWide(companyId: string, afterId?: string): Promise<RecordWidgetConfigurationRow[]> {
    const rows = await this.prisma.widget.findMany({
      where: { companyId, measure: { not: Prisma.AnyNull }, ...(afterId ? { id: { gt: afterId } } : {}) },
      select: { id: true, name: true, measure: true, deletedAt: true, view: { select: { deletedAt: true } } },
      orderBy: { id: "asc" },
      take: CONFIGURATION_CONSUMER_PAGE,
    });
    return rows.map(({ measure, ...row }) => ({ ...row, definition: measure }));
  }

  async getRecordWidgetQueriesCompanyWide(companyId: string, afterId?: string) {
    const rows = await this.prisma.widget.findMany({
      where: {
        companyId,
        OR: [
          { kind: WidgetKind.calendar, calendarQuery: { not: Prisma.AnyNull } },
          { kind: WidgetKind.map, mapQuery: { not: Prisma.AnyNull } },
        ],
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      select: {
        id: true,
        name: true,
        kind: true,
        calendarQuery: true,
        mapQuery: true,
        deletedAt: true,
        view: { select: { deletedAt: true } },
      },
      orderBy: { id: "asc" },
      take: CONFIGURATION_CONSUMER_PAGE,
    });
    return rows.map(({ calendarQuery, mapQuery, kind, ...row }) => ({
      ...row,
      kind: (kind === WidgetKind.map ? "map" : "calendar") as RecordWidgetQueryKind,
      definition: kind === WidgetKind.map ? mapQuery : calendarQuery,
    }));
  }

  async rewriteRecordWidgetQueryCompanyWide(
    companyId: string,
    id: string,
    kind: RecordWidgetQueryKind,
    query: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.widget.updateMany({
      where: { companyId, id, kind },
      data: { ...(kind === "map" ? { mapQuery: query } : { calendarQuery: query }), version: { increment: 1 } },
    });
  }

  async rewriteMeasureCompanyWide(companyId: string, id: string, measure: Prisma.InputJsonValue): Promise<void> {
    await this.prisma.widget.updateMany({
      where: { companyId, id },
      data: { measure, version: { increment: 1 } },
    });
  }
}
