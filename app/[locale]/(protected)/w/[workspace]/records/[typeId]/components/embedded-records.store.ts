import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { RecordGroupSummaryResult } from "@/features/records/record-grouping.schema";
import type { RecordQueryResult } from "@/features/records/record-query-result.schema";
import type { RecordColumn } from "@/features/records/record-columns";
import type { RecordRow } from "@/features/records/record-presentation";
import type { EmbeddedSublistPage } from "@/features/records/embedded-sublist";

import { action, makeObservable, observable } from "mobx";

import { getP13nAction, upsertP13nAction } from "@/app/actions";
import { ViewMode } from "@/core/base/base-query-builder";
import { captureApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { WorkspaceChangedError } from "@/core/errors/workspace-changed-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { readSublistColumns, sublistColumnsP13nId } from "@/features/p13n/sublist-columns.schema";
import { relationshipColumnKey } from "@/features/records/record-column.schema";
import {
  EMBEDDED_PAGE_SIZE,
  embeddedSublistLayout,
  embeddedSublistQueries,
  embeddedTotals,
} from "@/features/records/embedded-sublist";
import { RecordQuerySchema } from "@/features/records/record-query.schema";
import { mutateRecordAction, queryRecordsAction } from "../../actions";
import { RecordsStore } from "./records.store";

export function embeddedPresentation(
  editor: Omit<RecordPresentationResult, "systemColumnLabels" | "query" | "result" | "typeId">,
  typeId: string,
  systemColumnLabels: RecordPresentationResult["systemColumnLabels"],
): RecordPresentationResult {
  const writable = editor.permittedActions.includes("update");
  return {
    ...editor,
    typeId,
    permittedActions: [
      ...editor.permittedActions.filter((action) => action === "readOwn" || action === "readAll"),
      ...(writable ? (["create", "update", "delete"] as const) : []),
    ],
    systemColumnLabels,
    query: RecordQuerySchema.parse({ typeId }),
    result: { items: [] },
  };
}

function linkedColumnIds(columns: Pick<RecordColumn, "id" | "kind">[]): string[] {
  return columns.flatMap((column) =>
    column.kind === "relationship" || column.kind === "relationshipPath" ? [column.id] : [],
  );
}

export class EmbeddedRecordsStore extends RecordsStore {
  parent: RecordRef | null = null;
  totals: RecordGroupSummaryResult[] = [];
  total = 0;
  loadFailed = false;
  newChildName: string | null = null;
  columnChoice: string[] | null = null;
  private pagedRecordId: string | null = null;
  private choiceRequest: Promise<void> | null = null;
  private choiceSaving: Promise<unknown> = Promise.resolve();
  private choiceChanges = 0;
  private savedColumnChoice: string[] | null = null;
  private fetchedLinkColumns = new Set<string>();
  private readonly linkColumnsOfResult = new WeakMap<GetResult<RecordRow>, Set<string>>();
  constructor(
    rootStore: RootStore,
    presentation: RecordPresentationResult,
    private readonly parentRelationId: string,
    private readonly parentEditable: () => boolean,
    private readonly onChanged: () => Promise<void>,
  ) {
    super(rootStore, presentation);
    makeObservable(this, {
      parent: observable.ref,
      totals: observable.ref,
      total: observable,
      loadFailed: observable,
      newChildName: observable,
      columnChoice: observable.ref,
      setParent: action,
      setTotals: action,
      setLoadFailed: action,
      setNewChildName: action,
    });
  }
  override canUpdateRecord(record: RecordRow) {
    return super.canUpdateRecord(record) && this.parentEditable();
  }
  protected override async changeArrived() {
    await super.changeArrived();
    await this.onChanged();
  }
  setLoadFailed = (failed: boolean) => {
    this.loadFailed = failed;
  };
  load = async () => {
    try {
      await this.refresh();
      this.setLoadFailed(false);
    } catch (error) {
      if (notifyIfWorkspaceChanged(error)) return;
      this.setLoadFailed(true);
    }
  };
  override get supportsSelection() {
    return false;
  }
  override get canBoard() {
    return false;
  }
  get parentColumnId() {
    return relationshipColumnKey(this.parentRelationId, "outgoing");
  }
  get showsFirstPage() {
    const { page, pageSize } = this.pagination ?? { page: 1, pageSize: EMBEDDED_PAGE_SIZE };
    return page === 1 && pageSize === EMBEDDED_PAGE_SIZE && !this.sortDescriptor;
  }
  setParent = (parent: RecordRef | null) => {
    if (parent?.recordId !== this.parent?.recordId) this.newChildName = null;
    this.parent = parent;
    if (!parent || parent.recordId === this.pagedRecordId) return;
    if (this.pagedRecordId) {
      this.pagination = undefined;
      this.sortDescriptor = undefined;
    }
    this.pagedRecordId = parent.recordId;
  };
  setNewChildName = (name: string | null) => {
    this.newChildName = name;
  };
  setTotals = (totals: RecordGroupSummaryResult[], total: number) => {
    this.totals = totals;
    this.total = total;
  };
  private get layout() {
    return embeddedSublistLayout(
      this.presentation.model,
      this.presentation.typeId,
      this.parentRelationId,
      this.columnChoice,
    );
  }
  private get columnChoiceP13nId() {
    return sublistColumnsP13nId(this.presentation.typeId);
  }
  private applyColumnChoice = action((columns: string[] | null) => {
    this.columnChoice = columns;
    const { columnOrder, hiddenColumns } = this.layout;
    this.columnOrder = columnOrder;
    this.hiddenColumns = hiddenColumns;
    if (this.savedAppearance) this.savedAppearance = { ...this.savedAppearance, columnOrder, hiddenColumns };
  });
  private readColumnChoice(columns: string[] | null) {
    this.savedColumnChoice = columns;
    this.applyColumnChoice(columns);
  }
  private loadColumnChoice() {
    this.choiceRequest ??= getP13nAction({ p13nId: this.columnChoiceP13nId })
      .then((result) => {
        if (result.ok)
          this.readColumnChoice(readSublistColumns(result.data?.settings, this.type?.primaryFieldId)?.columns ?? null);
        else if (!notifyIfWorkspaceChanged(result)) this.choiceRequest = null;
      })
      .catch((error: unknown) => {
        this.choiceRequest = null;
        captureApplicationError(error);
      });
    return this.choiceRequest;
  }
  setColumnChoice = (columns: string[] | null) => {
    const change = ++this.choiceChanges;
    this.applyColumnChoice(columns);
    const saved = this.choiceSaving.then(async () => {
      try {
        await this.saveColumnChoice(columns);
      } finally {
        if (change === this.choiceChanges) await this.showSavedColumnChoice();
      }
    });
    this.choiceSaving = saved.catch(() => undefined);
    return saved;
  };
  private async saveColumnChoice(columns: string[] | null) {
    if (this.rootStore.appMode !== "demo") {
      const result = await upsertP13nAction({
        p13nId: this.columnChoiceP13nId,
        settings: columns ? { columns, version: 2 } : null,
      });
      if (!result.ok) {
        toastZodErrorTree(result.error);
        return;
      }
    }
    this.savedColumnChoice = columns;
  }
  private async showSavedColumnChoice() {
    this.applyColumnChoice(this.savedColumnChoice);
    const missesRows = linkedColumnIds(this.shownColumns).some((id) => !this.fetchedLinkColumns.has(id));
    if (missesRows && this.parent) await this.refresh();
  }
  override arrangeColumns({ columnOrder, hiddenColumns }: { columnOrder?: string[]; hiddenColumns?: string[] }) {
    const order = columnOrder ?? this.orderedColumns.map((column) => column.uid);
    const hidden = new Set(hiddenColumns ?? this.hiddenColumns);
    runUserAction(() => this.setColumnChoice(order.filter((uid) => uid !== this.primaryColumnId && !hidden.has(uid))));
  }
  private get shownColumns() {
    return this.layout.shown;
  }
  hydrate = (page: EmbeddedSublistPage) => {
    this.choiceRequest = Promise.resolve();
    this.readColumnChoice(page.columns);
    this.fetchedLinkColumns = new Set(linkedColumnIds(this.shownColumns));
    this.setTotals(page.totals, page.rows.total);
    this.setItems(this.rowsResult(page.rows, EMBEDDED_PAGE_SIZE));
    this.setLoadFailed(false);
  };
  private rowsResult(
    rows: RecordQueryResult,
    pageSize: NonNullable<GetResult<RecordRow>["pagination"]>["pageSize"],
    sort?: GetQueryParams["sortDescriptor"],
  ): GetResult<RecordRow> {
    const { columnOrder, hiddenColumns } = this.layout;
    return {
      items: rows.records.map((record) => ({ ...record, id: record.ref.recordId })) as RecordRow[],
      pagination: {
        page: rows.page,
        pageSize,
        total: rows.total,
        totalPages: Math.max(1, Math.ceil(rows.total / pageSize)),
      },
      columnOrder,
      hiddenColumns,
      sortDescriptor: sort ?? undefined,
      viewMode: ViewMode.table,
      viewPersistable: false,
    };
  }
  createChild = async (fieldId: string, name: string) => {
    if (!this.parent) return { created: false };
    const result = await mutateRecordAction({
      expectedRevision: this.presentation.model.revision,
      idempotencyKey: crypto.randomUUID(),
      mutation: {
        action: "create",
        typeId: this.presentation.typeId,
        fields: [{ fieldId, value: { kind: "text", value: name } }],
        links: [{ relationId: this.parentRelationId, direction: "outgoing", record: this.parent }],
      },
    });
    if (notifyIfWorkspaceChanged(result)) throw new WorkspaceChangedError();
    if (!result.ok) return { created: false };
    if (result.data.status === "pending") this.setBoardOperation(result.data.operationId);
    else await this.onChanged();
    return { created: true };
  };
  protected override async refreshAction(params?: GetQueryParams): Promise<GetResult<RecordRow>> {
    const type = this.type;
    const parent = this.parent;
    if (!type || !parent) return { items: [], viewMode: ViewMode.table, viewPersistable: false };
    const sort = params?.sortDescriptor ?? this.sortDescriptor ?? undefined;
    await this.loadColumnChoice();
    const page = params?.pagination?.page ?? params?.page ?? 1;
    const pageSize = params?.pagination?.pageSize ?? this.pagination?.pageSize ?? EMBEDDED_PAGE_SIZE;
    const shown = this.shownColumns;
    const queries = embeddedSublistQueries({
      typeId: type.id,
      parentRelationId: this.parentRelationId,
      parentRecordId: parent.recordId,
      shown,
      page,
      pageSize,
      sort,
    });
    const [loaded, totals] = await Promise.all([
      queryRecordsAction(queries.rows()),
      queries.totals ? queryRecordsAction(queries.totals) : Promise.resolve(null),
    ]);
    const lastPage = loaded.ok ? Math.max(1, Math.ceil(loaded.data.total / pageSize)) : 1;
    const rows =
      loaded.ok && !loaded.data.records.length && page > lastPage
        ? await queryRecordsAction(queries.rows(lastPage))
        : loaded;
    if (notifyIfWorkspaceChanged(rows) || notifyIfWorkspaceChanged(totals)) throw new WorkspaceChangedError();
    if (!rows.ok) throw new Error("The sub-list could not be loaded.");
    this.setTotals(embeddedTotals(totals?.ok ? totals.data : null), rows.data.total);
    const result = this.rowsResult(rows.data, pageSize, sort);
    this.linkColumnsOfResult.set(result, new Set(linkedColumnIds(shown)));
    return result;
  }
  protected override onRefreshAccepted(result: GetResult<RecordRow>) {
    super.onRefreshAccepted(result);
    this.fetchedLinkColumns = this.linkColumnsOfResult.get(result) ?? this.fetchedLinkColumns;
  }
}
