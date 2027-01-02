import type { GetResult } from "@/core/base/base-get.interactor";
import { action, comparer, computed, makeObservable, observable, runInAction } from "mobx";
import deepEqual from "fast-deep-equal/es6";

import type { GetQueryParams } from "@/core/base/base-get.schema";
import type { RootStore } from "@/core/stores/root.store";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";
import type { RecordRow } from "@/features/records/record-presentation";
import type {
  MutateRecordInput,
  RecordLinkChange,
  RecordOperationResult,
} from "@/features/records/record-query.schema";
import type { RecordFieldView, RecordScalarInput } from "@/features/records/record-model.schema";
import type { ReplacedRecordVersion } from "./record-editor.store";
import type { RecordFieldSaveOutcome } from "./record-field-value.store";

import { BaseDataViewStore } from "@/core/base/base-data-view.store";
import { recordSurfaceKey } from "@/core/data-view/data-view-keys";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { captureApplicationError, reportApplicationError } from "@/core/errors/report-application-error";
import { recordColumns } from "@/features/records/record-columns";
import { recordListProjection } from "@/features/records/record-list-projection";
import { withFormulaReferences } from "@/features/records/formula-references";
import { recordSummaryFields } from "@/features/records/record-grouping";
import { MANUAL_ORDER_SORT_KEY } from "@/features/records/record-column.schema";
import { recordColumnPresentation, recordDefaults } from "@/features/records/record-presentation";
import { keepRowPlaces, type RowPlaces, sameRowPlaces } from "./record-row-places";
import { mutateRecordConfirmed } from "@/app/components/passkeys/mutate-record-confirmed";
import { getRecordAction, getRecordPresentationAction, resetRecordViewAction } from "../../actions";
import { movedToTrashOr, movingToTrash } from "@/features/trash/moved-to-trash";
import { focusHref } from "@/components/focus/focus-href";
import { actionData } from "@/core/utils/action-data";
import type { CalendarDate } from "@/features/record-calendar/calendar-date";
import type { CalendarRange, CalendarViewMode, CalendarWindow } from "@/core/data-view/calendar-view-config.schema";
import { calendarViewMode } from "@/core/data-view/calendar-view-config.schema";
import { ViewMode } from "@/core/base/base-query-builder";
import {
  isCalendarColorField,
  isCalendarDateField,
  isCalendarEndField,
  isCalendarRangeField,
  resolveCalendarFields,
} from "@/features/record-calendar/record-calendar-query";
import type { CalendarEdit } from "@/features/record-calendar/calendar-entries";
import {
  calendarCreateValues,
  calendarEditChanges,
  calendarEntryResizable,
} from "@/features/record-calendar/calendar-entries";
import { calendarWindowRange } from "@/features/record-calendar/calendar-window";
import { zonedDate } from "@/features/record-calendar/zoned-time";
import { browserTimeZone } from "@/core/utils/time-zone";

export const UNTITLED_COLUMN_ID = "record:title";
export const NUMBER_VALUE_TYPES: RecordFieldView["valueType"][] = ["number", "currency"];

export class RecordsStore extends BaseDataViewStore<RecordRow> {
  presentation: RecordPresentationResult;
  pendingBoardOperation: string | null = null;
  pendingBulkOperation: string | null = null;
  calendarAnchor: CalendarDate | null = null;
  calendarDisplayMode: CalendarViewMode | null = null;
  calendarTimeZoneOverride: string | null = null;
  calendarRange: CalendarRange | null = null;
  calendarResultSeq = 0;
  isBulkMutating = false;
  private bulkRefreshGeneration = 0;
  private awaitingBulkRefresh: number | null = null;
  private bulkRefreshRetryNeeded = false;
  private readonly selectionRows = new Map<string, RecordRow>();
  private bulkRequest: { signature: string; input: MutateRecordInput } | null = null;
  private readonly runningChanges = new Map<string, Promise<unknown>>();
  private readonly replacedVersions = new Map<string, number[]>();
  private readonly keptRows = observable.set<{ id: string }>([], { deep: false });
  private placesKept = false;
  private readonly boardRequests = new Map<string, { signature: string; input: MutateRecordInput }>();
  private readonly loaded = new WeakMap<
    GetResult<RecordRow>,
    { presentation: RecordPresentationResult; bulkRefreshGeneration: number }
  >();
  constructor(rootStore: RootStore, presentation: RecordPresentationResult) {
    super(rootStore);
    this.presentation = presentation;
    this.schemaSettingsHref = presentation.canManageSchema ? `/configure?typeId=${presentation.typeId}` : undefined;
    makeObservable<this, "awaitingBulkRefresh" | "bulkRefreshRetryNeeded">(this, {
      presentation: observable.ref,
      fields: computed,
      type: computed,
      recordPictureFieldId: computed,
      differsFromDefaultLayout: computed,
      recordColumns: computed,
      projectionColumns: computed,
      hasRequiredData: computed,
      columnHeaders: computed({ equals: comparer.structural }),
      firstNumberColumnId: computed,
      formulaModel: computed,
      setPresentation: action,
      moveItemBetweenGroups: action.bound,
      pendingBoardOperation: observable,
      setBoardOperation: action,
      keepRow: action,
      calendarAnchor: observable,
      calendarDisplayMode: observable,
      calendarTimeZoneOverride: observable,
      calendarRange: observable.ref,
      calendarResultSeq: observable,
      calendarFields: computed,
      calendarDateFields: computed,
      calendarColorFields: computed,
      calendarWindow: computed,
      canCalendar: computed,
      calendarMode: computed,
      calendarFieldOptions: computed,
      canCreateCalendarRecord: computed,
      setCalendarAnchor: action,
      setCalendarDisplayMode: action,
      setCalendarTimeZone: action,
      pendingBulkOperation: observable,
      isBulkMutating: observable,
      awaitingBulkRefresh: observable,
      bulkRefreshRetryNeeded: observable,
      canRetryBulkRefresh: computed,
      setBulkState: action,
      bulkCompleted: action,
      setBulkRefreshRetryNeeded: action,
    });
  }
  protected override onSelectionChanged() {
    for (const [id] of this.selectionRows) if (!this.selectedIds.has(id)) this.selectionRows.delete(id);
    for (const row of this.items ?? [])
      if (this.selectedIds.has(row.id) && !this.selectionRows.has(row.id)) this.selectionRows.set(row.id, row);
  }
  override get supportsBoard() {
    return true;
  }
  get calendarTimeZone() {
    return this.calendarTimeZoneOverride ?? browserTimeZone();
  }
  setCalendarTimeZone = (timeZone: string | null) => {
    this.calendarTimeZoneOverride = timeZone;
  };
  get calendarDateFields() {
    return this.fields.filter(isCalendarDateField);
  }
  get calendarColorFields() {
    return this.fields.filter(isCalendarColorField);
  }
  override get supportsCalendar() {
    return true;
  }
  override get canCalendar() {
    return this.calendarDateFields.length > 0;
  }
  override get defaultCalendar() {
    const dateField = this.calendarDateFields[0];
    return dateField
      ? { dateFieldId: dateField.id, endDateFieldId: null, colorFieldId: null, mode: "month" as const }
      : null;
  }
  override get calendarFieldOptions() {
    const choice = (field: RecordFieldView) => ({ id: field.id, label: field.label });
    return {
      dates: this.calendarDateFields.map(choice),
      endsFor: (dateFieldId: string) => {
        const start = this.fields.find((field) => field.id === dateFieldId);
        if (!start || isCalendarRangeField(start)) return [];
        return this.fields.filter((field) => field.id !== start.id && isCalendarEndField(field, start)).map(choice);
      },
      colors: this.calendarColorFields.map(choice),
    };
  }
  get calendarMode(): CalendarViewMode {
    return this.calendarDisplayMode ?? calendarViewMode(this.calendar);
  }
  get calendarFocusDate(): CalendarDate {
    return this.calendarAnchor ?? zonedDate(new Date(), this.calendarTimeZone);
  }
  override get calendarFieldIds() {
    return new Set([...this.calendarDateFields, ...this.calendarColorFields].map((field) => field.id));
  }
  get calendarFields() {
    return this.calendar ? resolveCalendarFields(this.presentation.typeId, this.calendar, this.fields) : null;
  }
  get calendarWindow(): CalendarWindow | null {
    if (!this.calendarFields) return null;
    return { ...calendarWindowRange(this.calendarMode, this.calendarFocusDate), timeZone: this.calendarTimeZone };
  }
  setCalendarAnchor = (anchor: CalendarDate) => {
    if (anchor === this.calendarAnchor) return;
    this.calendarAnchor = anchor;
    if (this.viewMode === ViewMode.calendar) void this.refreshQuery().catch(reportApplicationError);
  };
  setCalendarDisplayMode = (mode: CalendarViewMode | null) => {
    if (mode === this.calendarDisplayMode) return;
    this.calendarDisplayMode = mode;
    if (this.viewMode === ViewMode.calendar) void this.refreshQuery().catch(reportApplicationError);
  };
  protected override extraQueryParams() {
    const window = this.viewMode === ViewMode.calendar ? this.calendarWindow : null;
    return { timeZone: this.calendarTimeZone, ...(window ? { calendarWindow: window } : {}) };
  }
  canMoveCalendarRecord(record: RecordRow) {
    const fields = this.calendarFields;
    return Boolean(
      fields &&
        this.canUpdateRecord(record) &&
        !this.runningChanges.has(record.id) &&
        [fields.start, fields.end].every((field) => !field || field.behavior.kind === "input"),
    );
  }
  canResizeCalendarRecord(record: RecordRow) {
    const fields = this.calendarFields;
    return Boolean(fields && calendarEntryResizable(fields) && this.canMoveCalendarRecord(record));
  }
  moveCalendarRecord = async (record: RecordRow, edit: CalendarEdit): Promise<RecordFieldSaveOutcome> => {
    const fields = this.calendarFields;
    if (!fields || !this.canMoveCalendarRecord(record)) return { saved: false };
    const changes = calendarEditChanges(record, fields, edit, this.calendarTimeZone);
    if (!changes) return { saved: false };
    if (!changes.length) return { saved: true };
    return this.updateRecord(record, { fields: changes });
  };
  get canCreateCalendarRecord() {
    const fields = this.calendarFields;
    return Boolean(
      fields &&
        this.presentation.permittedActions.includes("create") &&
        [fields.start, fields.end].every((field) => !field || field.behavior.kind === "input"),
    );
  }
  createCalendarRecord = (date: CalendarDate, minutes: number | null, opener?: HTMLElement | null) => {
    const fields = this.calendarFields;
    if (!fields || !this.canCreateCalendarRecord) return;
    this.rootStore.recordWorkspaceStore.open(
      { typeId: this.presentation.typeId, values: calendarCreateValues(fields, date, minutes, this.calendarTimeZone) },
      opener,
    );
  };
  override get recordPictureFieldId() {
    const fieldId = this.presentation.model.capabilities
      .find((binding) => binding.kind === "avatar" && binding.typeId === this.presentation.typeId)
      ?.fields.find((field) => field.role === "image")?.fieldId;
    return this.fields.find((field) => field.id === fieldId && field.valueType === "url" && !field.multiple)?.id;
  }
  override get supportsSelection() {
    return (
      this.presentation.permittedActions.includes("update") || this.presentation.permittedActions.includes("delete")
    );
  }
  override isItemSelectable(_item: RecordRow) {
    return !this.isBulkMutating && !this.pendingBulkOperation;
  }
  override itemName(item: RecordRow) {
    const title = item.fields.find((field) => field.fieldId === this.type?.primaryFieldId)?.result;
    if (title?.state !== "value" || title.value.kind !== "text") return null;
    return title.value.value.trim() || null;
  }
  get selectionTargets() {
    return [...this.selectedIds].map((id) => {
      const row = this.selectionRows.get(id);
      if (!row) throw new Error("A selected record must be reloaded before it can be changed.");
      return {
        ref: { typeId: row.ref.typeId, recordId: row.ref.recordId },
        expectedVersion: this.versionAfterOwnChanges(row),
      };
    });
  }
  setBulkState = (loading: boolean, operationId: string | null = this.pendingBulkOperation) => {
    this.isBulkMutating = loading || this.awaitingBulkRefresh !== null;
    this.pendingBulkOperation = operationId;
  };
  bulkCompleted = async () => {
    this.awaitingBulkRefresh = ++this.bulkRefreshGeneration;
    this.setBulkRefreshRetryNeeded(false);
    this.setBulkState(true);
    try {
      await this.rootStore.recordWorkspaceStore.invalidate();
      if (this.awaitingBulkRefresh !== null) await this.refreshQuery();
    } finally {
      this.setBulkRefreshRetryNeeded(this.awaitingBulkRefresh !== null);
    }
  };
  bulkStopped = () => this.setBulkState(false, null);
  setBulkRefreshRetryNeeded = (needed: boolean) => {
    this.bulkRefreshRetryNeeded = needed;
  };
  retryBulkRefresh = async () => {
    if (!this.canRetryBulkRefresh) return;
    this.setBulkRefreshRetryNeeded(false);
    try {
      await this.refreshQuery();
    } finally {
      this.setBulkRefreshRetryNeeded(this.awaitingBulkRefresh !== null);
    }
  };
  get canRetryBulkRefresh() {
    return this.awaitingBulkRefresh !== null && this.bulkRefreshRetryNeeded;
  }
  bulkMutation = async (mutation: Extract<MutateRecordInput["mutation"], { action: "updateMany" | "deleteMany" }>) => {
    if (this.isBulkMutating || this.pendingBulkOperation) return false;
    const signature = JSON.stringify({
      revision: this.presentation.model.revision,
      mutation,
    });
    const input =
      this.bulkRequest?.signature === signature
        ? this.bulkRequest.input
        : {
            expectedRevision: this.presentation.model.revision,
            idempotencyKey: crypto.randomUUID(),
            mutation,
          };
    this.bulkRequest = { signature, input };
    this.setBulkState(true);
    try {
      const result = await mutateRecordConfirmed(this.rootStore, input);
      this.bulkRequest = null;
      if (!result.ok) {
        toastZodErrorTree(result.error);
        await this.refresh();
        return false;
      }
      if (result.data.status === "pending") {
        this.setBulkState(false, result.data.operationId);
        return mutation.action === "deleteMany"
          ? movingToTrash(result.data.operationId, mutation.targets.length)
          : true;
      }
      try {
        await this.bulkCompleted();
      } catch (error) {
        reportApplicationError(error);
      }
      return movedToTrashOr(result.data);
    } finally {
      this.setBulkState(false);
    }
  };
  bulkUpdateField = async (fieldId: string, value: RecordScalarInput | null) =>
    Boolean(
      await this.bulkMutation({
        action: "updateMany",
        targets: this.selectionTargets,
        fields: [{ fieldId, value }],
      }),
    );
  canUpdateRecord(record: RecordRow) {
    return (
      this.presentation.permittedActions.includes("update") &&
      ((!this.isBulkMutating && !this.pendingBulkOperation && !this.pendingBoardOperation) || this.isKept(record.id))
    );
  }
  keepRow = (id: string) => {
    const row = { id };
    this.keptRows.add(row);
    return action(() => {
      this.keptRows.delete(row);
      queueMicrotask(this.releasePlaces);
    });
  };
  private isKept = (id: string) => [...this.keptRows].some((row) => row.id === id);
  private keepPlaces(shown: RowPlaces) {
    const read = { items: this.items, grouping: this.groupingResult };
    const kept = keepRowPlaces(shown, read, this.isKept);
    if (sameRowPlaces(kept, read)) return;
    this.placesKept = true;
    this.items = kept.items;
    this.groupingResult = kept.grouping;
    const listed = new Set(read.items.map((row) => row.id));
    for (const row of kept.items) {
      if (!listed.has(row.id) && !this.runningChanges.has(row.id))
        void this.readRow(row).catch(captureApplicationError);
    }
  }
  private releasePlaces = () => {
    if (!this.placesKept || this.keptRows.size > 0 || this.runningChanges.size > 0) return;
    this.placesKept = false;
    this.refreshInBackground();
  };
  updateRecordField = (record: RecordRow, fieldId: string, value: RecordScalarInput | null, onAccepted?: () => void) =>
    this.updateRecord(record, { fields: [{ fieldId, value }] }, { latest: true, onAccepted });
  updateRecordLinks = (record: RecordRow, linkChanges: RecordLinkChange[]) =>
    this.updateRecord(record, { fields: [], linkChanges }, { latest: true });
  updateRecordAssignees = (record: RecordRow, assignedUserIds: string[]) =>
    this.updateRecord(record, { fields: [], assignedUserIds });
  private updateRecord = async (
    record: RecordRow,
    changes: {
      fields: { fieldId: string; value: RecordScalarInput | null }[];
      linkChanges?: RecordLinkChange[];
      assignedUserIds?: string[];
    },
    { latest = false, onAccepted }: { latest?: boolean; onAccepted?: () => void } = {},
  ): Promise<RecordFieldSaveOutcome> => {
    if (!this.canUpdateRecord(record)) return { saved: false };
    const row = (latest && this.listedRow(record.id)) || record;
    return this.inTurn(row.id, async () => {
      const expectedVersion = this.versionAfterOwnChanges(row);
      const result = await mutateRecordConfirmed(this.rootStore, {
        expectedRevision: this.presentation.model.revision,
        idempotencyKey: crypto.randomUUID(),
        mutation: {
          action: "update",
          ref: { typeId: row.ref.typeId, recordId: row.ref.recordId },
          expectedVersion,
          ...changes,
        },
      });
      if (!result.ok) {
        if (result.failure?.kind === "validation") {
          return {
            saved: false,
            invalid: [...new Set(result.failure.issues.map((issue) => issue.message))],
          };
        }
        toastZodErrorTree(result.error);
        await this.refresh();
        return { saved: false };
      }
      if (result.data.status === "completed") this.versionReplaced({ recordId: row.id, version: expectedVersion });
      onAccepted?.();
      await this.changeAccepted(result.data);
      const listed = this.listedRow(row.id);
      if (listed && this.isOutdated(listed)) await this.readRow(listed).catch(captureApplicationError);
      return { saved: true };
    });
  };
  private inTurn = async <T>(id: string, change: () => Promise<T>): Promise<T> => {
    const running = this.runningChanges.get(id);
    const turn = running ? running.then(change, change) : change();
    this.runningChanges.set(id, turn);
    try {
      return await turn;
    } finally {
      if (this.runningChanges.get(id) === turn) this.runningChanges.delete(id);
      this.releasePlaces();
    }
  };
  private async changeAccepted(result: RecordOperationResult): Promise<void> {
    if (result.status === "pending") this.setBoardOperation(result.operationId);
    else await this.changeArrived();
  }
  protected async changeArrived(): Promise<void> {
    await this.rootStore.recordWorkspaceStore.invalidate();
  }
  private listedRow(id: string) {
    return this.items.find((row) => row.id === id);
  }
  versionReplaced = ({ recordId, version }: ReplacedRecordVersion) => {
    this.replacedVersions.set(recordId, [...(this.replacedVersions.get(recordId) ?? []), version]);
  };
  versionAfterOwnChanges(row: RecordRow) {
    const replaced = this.replacedVersions.get(row.id) ?? [];
    let version = row.version;
    while (replaced.includes(version)) version += 1;
    return version;
  }
  rowChangedByOthers(opened: RecordRow) {
    const listed = this.listedRow(opened.id);
    return listed && listed.version > this.versionAfterOwnChanges(opened) ? listed : null;
  }
  private isOutdated(row: RecordRow) {
    return row.version <= (this.replacedVersions.get(row.id)?.at(-1) ?? 0);
  }
  private async readRow(row: RecordRow): Promise<void> {
    const { includeRelationships, includePaths } = this.requiredData;
    const result = await getRecordAction({
      typeId: row.ref.typeId,
      recordId: row.ref.recordId,
      includeRelationships,
      includePaths,
    });
    if (!result.ok) {
      if (result.failure?.kind === "not_found" || result.failure?.kind === "authorization") {
        runInAction(() => {
          this.items = this.items.filter((item) => item.id !== row.id);
        });
      }
      return;
    }
    const read = { ...result.data, id: row.id };
    runInAction(() => {
      this.items = this.items.map((item) => (item.id === row.id && item.version <= read.version ? read : item));
    });
  }
  setBoardOperation = (operationId: string | null) => {
    this.pendingBoardOperation = operationId;
  };
  boardOperationCompleted = async () => {
    this.setBoardOperation(null);
    await this.changeArrived();
  };
  boardOperationStopped = () => {
    this.setBoardOperation(null);
  };
  override get supportsManualOrder() {
    return true;
  }
  override get manualOrderActive() {
    return this.sortDescriptor?.field === MANUAL_ORDER_SORT_KEY;
  }
  private get groupChoiceField() {
    const field = this.fields.find((candidate) => candidate.id === this.groupingResult?.columnId);
    return field?.valueType === "select" && !field.multiple ? field : undefined;
  }
  private groupOption(groupKey: string) {
    const optionId = groupKey.startsWith("value:") ? groupKey.slice(6) : null;
    return this.groupChoiceField?.options.find((option) => option.id === optionId);
  }
  override canCreateInGroup(groupKey: string): boolean {
    return (
      this.presentation.permittedActions.includes("create") &&
      this.groupChoiceField?.behavior.kind === "input" &&
      this.groupOption(groupKey) !== undefined
    );
  }
  override createInGroup(groupKey: string, returnFocusTo?: HTMLElement | null): void {
    const field = this.groupChoiceField;
    const option = this.groupOption(groupKey);
    if (!field || !option || !this.canCreateInGroup(groupKey)) return;
    this.rootStore.recordWorkspaceStore.open(
      { typeId: this.presentation.typeId, values: { [field.id]: { kind: "select", value: option.id } } },
      returnFocusTo,
    );
  }
  override groupEditHref(groupKey: string): string | undefined {
    const field = this.groupChoiceField;
    if (!this.presentation.canManageSchema || !field) return undefined;
    const option = this.groupOption(groupKey);
    if (!option) return undefined;
    return focusHref({ kind: "option", id: `${field.id}.${option.id}`, typeId: this.presentation.typeId });
  }
  override async moveItemBetweenGroups(
    params: Parameters<BaseDataViewStore<RecordRow>["moveItemBetweenGroups"]>[0],
  ): Promise<void> {
    const field = this.fields.find((field) => field.id === this.groupingResult?.columnId);
    if (
      !field ||
      !this.canMoveItemBetweenGroups(params.item) ||
      !this.groupingResult?.supportsDragWriteBack ||
      this.pendingBoardOperation ||
      this.runningChanges.has(params.item.id)
    )
      return;
    const value = params.value?.startsWith("value:") ? params.value.slice(6) : null;
    if (params.value !== null && (value === null || !field.options.some((option) => option.id === value))) return;
    const crossing = params.fromGroupKey !== params.toGroupKey;
    const manual = this.manualOrderActive;
    if (!crossing && !manual) return;
    const snapshot = this.moveInGrouping(
      params.item.id,
      params.fromGroupKey,
      params.toGroupKey,
      params.beforeId ?? null,
    );
    await this.inTurn(params.item.id, async () => {
      let input: MutateRecordInput = {
        expectedRevision: this.presentation.model.revision,
        idempotencyKey: crypto.randomUUID(),
        mutation: {
          action: "update",
          ref: {
            typeId: params.item.ref.typeId,
            recordId: params.item.ref.recordId,
          },
          expectedVersion: params.item.version,
          fields: crossing
            ? [
                {
                  fieldId: field.id,
                  value: value === null ? null : { kind: "select", value },
                },
              ]
            : [],
          ...(manual
            ? {
                placement: {
                  ...(params.afterId ? { afterRecordId: params.afterId } : {}),
                  ...(params.beforeId ? { beforeRecordId: params.beforeId } : {}),
                  ...(field.behavior.kind === "input" ? { groupFieldId: field.id } : {}),
                },
              }
            : {}),
        },
      };
      const signature = JSON.stringify({
        revision: input.expectedRevision,
        mutation: input.mutation,
      });
      const previous = this.boardRequests.get(params.item.id);
      if (previous?.signature === signature) input = previous.input;
      else this.boardRequests.set(params.item.id, { signature, input });
      const result = await mutateRecordConfirmed(this.rootStore, input);
      this.boardRequests.delete(params.item.id);
      if (!result.ok) {
        if (snapshot) this.restoreGrouping(snapshot);
        toastZodErrorTree(result.error);
        await this.refresh();
        return;
      }
      if (crossing && result.data.status === "completed")
        this.versionReplaced({ recordId: params.item.id, version: params.item.version });
      await this.changeAccepted(result.data);
    });
  }
  resetLayout = async () => {
    await this.settleViewState();
    const result = await resetRecordViewAction({
      surfaceKey: recordSurfaceKey(this.presentation.typeId),
      viewKey: this.activeViewKey,
      fields: ["columnOrder", "columnWidths", "hiddenColumns", "viewMode", "grouping", "sortDescriptor"],
    });
    if (!result.ok) {
      toastZodErrorTree(result.error);
      return;
    }
    await this.reloadSavedView();
  };
  get fields() {
    return this.presentation.model.fields.filter(
      (field) => field.typeId === this.presentation.typeId && !field.archived,
    );
  }
  get type() {
    return this.presentation.model.types.find((type) => type.id === this.presentation.typeId);
  }
  override get summaryFields() {
    return recordSummaryFields(this.presentation.typeId, this.fields).map((field) => ({
      id: field.id,
      label: field.label,
    }));
  }
  override get recordLabels() {
    return this.type ? { singular: this.type.label, plural: this.type.pluralLabel } : undefined;
  }
  get columnsDefinition() {
    const columns = this.recordColumns.map((column) => ({
      uid: column.id,
      label: column.label,
      sortable: column.sortable,
    }));
    return this.type && !this.type.primaryFieldId
      ? [{ uid: UNTITLED_COLUMN_ID, label: this.type.label, sortable: false }, ...columns]
      : columns;
  }
  get recordColumns() {
    return recordColumns(this.presentation.typeId, this.presentation.model).map((column) => ({
      ...column,
      label: column.kind === "system" ? this.presentation.systemColumnLabels[column.id] : column.label,
    }));
  }
  override get viewTypeLabel() {
    return this.type?.pluralLabel;
  }
  override get differsFromDefaultLayout() {
    if (!this.type) return false;
    const defaults = recordDefaults(
      this.presentation.typeId,
      this.presentation.model.fields,
      this.presentation.model.capabilities,
      this.type.primaryFieldId,
    );
    const available = new Set(this.columnsDefinition.map((column) => column.uid));
    const nameId = this.type.primaryFieldId;
    const order =
      nameId && this.columnOrder.length > 0 && !this.columnOrder.includes(nameId)
        ? [nameId, ...this.columnOrder]
        : this.columnOrder;
    const columns = (ids: string[] | undefined) => (ids ?? []).filter((id) => available.has(id));
    const sort = (descriptor: { field: string; direction: string } | null | undefined) =>
      descriptor ? { field: descriptor.field, direction: descriptor.direction } : null;
    const grouping = (value: { field: string; bucket?: string } | null | undefined) =>
      value ? { field: value.field, bucket: value.bucket ?? null } : null;
    return (
      !deepEqual(columns(order), columns(defaults.columnOrder)) ||
      !deepEqual(new Set(columns(this.hiddenColumns)), new Set(columns(defaults.hiddenColumns))) ||
      Object.keys(this.columnWidths).length > 0 ||
      this.viewMode !== defaults.viewMode ||
      !deepEqual(grouping(this.grouping), grouping(defaults.grouping)) ||
      !deepEqual(sort(this.sortDescriptor), sort(defaults.sortDescriptor))
    );
  }
  get columnHeaders(): [id: string, label: string][] {
    return this.recordColumns.map((column) => [column.id, column.label]);
  }
  get firstNumberColumnId() {
    const numeric = new Set(
      this.recordColumns
        .filter((column) => column.kind === "field" && NUMBER_VALUE_TYPES.includes(column.field.valueType))
        .map((column) => column.id),
    );
    return this.visibleColumns.find((column) => numeric.has(column.uid))?.uid ?? null;
  }
  get formulaModel() {
    return withFormulaReferences(this.presentation.model, this.presentation.formulaReferences);
  }
  override get orderedColumns() {
    const columns = super.orderedColumns;
    const nameId = this.type?.primaryFieldId;
    const name = columns.find((column) => column.uid === nameId);
    if (!name || this.columnOrder.includes(name.uid)) return columns;
    return [name, ...columns.filter((column) => column !== name)];
  }
  override get primaryColumnId(): string | undefined {
    return this.type && !this.type.primaryFieldId ? UNTITLED_COLUMN_ID : undefined;
  }
  get filterColumns() {
    return [
      ...this.fields.map(recordColumnPresentation),
      ...this.recordColumns
        .filter((column) => column.kind !== "field")
        .map((column) =>
          column.kind === "relationshipPath"
            ? {
                id: column.id,
                label: column.label,
                type: "recordReference" as const,
                typeId: column.targetTypeId,
              }
            : column.kind === "relationship"
              ? {
                  id: column.id,
                  label: column.label,
                  type: "recordReference" as const,
                  typeId: column.direction === "outgoing" ? column.relation.targetTypeId : column.relation.sourceTypeId,
                }
              : {
                  id: column.id,
                  label: column.label,
                  type: column.id === "system:assignedTo" ? ("member" as const) : ("dateTime" as const),
                },
        ),
      ...this.filterableFields.flatMap((field) =>
        field.typeId && !this.recordColumns.some((column) => column.id === field.field)
          ? [
              {
                id: field.field,
                label: field.label ?? field.field,
                type: "recordReference" as const,
                typeId: field.typeId,
              },
            ]
          : [],
      ),
    ];
  }
  get canManage() {
    return (
      this.presentation.permittedActions.includes("create") || this.presentation.permittedActions.includes("update")
    );
  }
  get canExport() {
    return (
      this.presentation.permittedActions.includes("readAll") || this.presentation.permittedActions.includes("readOwn")
    );
  }
  override get canCreate() {
    return this.presentation.permittedActions.includes("create");
  }
  setPresentation = (presentation: RecordPresentationResult) => {
    if (presentation === this.presentation || presentation.model.revision < this.presentation.model.revision) return;
    this.presentation = presentation;
  };
  override setItems(args: GetResult<RecordRow>): void {
    runInAction(() => {
      const partial = Boolean(args.grouping?.partial);
      const typing = this.keptRows.size > 0 && (partial || !this.isRefreshing);
      const shown = { items: this.items, grouping: this.groupingResult };
      super.setItems(args);
      if (!partial) this.placesKept = false;
      if (typing) this.keepPlaces(shown);
      if (!partial) this.calendarRange = args.calendarRange ?? null;
      for (const row of args.items) if (this.selectedIds.has(row.id)) this.selectionRows.set(row.id, row);
    });
    queueMicrotask(() => {
      if (this.dataRequest.status === "ready" && !this.hasRequiredData)
        void this.refreshQuery().catch(captureApplicationError);
    });
  }
  protected onRefreshAccepted(result: GetResult<RecordRow>) {
    this.calendarRange = result.calendarRange ?? null;
    this.calendarResultSeq += 1;
    const loaded = this.loaded.get(result);
    if (loaded) this.setPresentation(loaded.presentation);
    if (loaded?.bulkRefreshGeneration === this.awaitingBulkRefresh && !result.grouping?.partial) {
      this.awaitingBulkRefresh = null;
      this.setBulkRefreshRetryNeeded(false);
      this.clearSelection();
      this.setBulkState(false, null);
    }
  }
  get projectionColumns(): string[] {
    return this.recordColumns.filter((column) => !this.hiddenColumns.includes(column.id)).map((column) => column.id);
  }
  private get requiredData() {
    return recordListProjection(this.presentation.typeId, this.presentation.model, {
      hiddenColumns: this.hiddenColumns,
      viewMode: this.viewMode,
      grouping: this.grouping,
      calendar: this.calendar,
    });
  }
  get hasRequiredData(): boolean {
    if (this.presentation.query.fields === undefined && this.presentation.query.includeRelationships === undefined)
      return true;
    const required = this.requiredData;
    return this.items.every(
      (row) =>
        (required.fields.every((id) => row.fields.some((field) => field.fieldId === id)) &&
          required.includeRelationships.every((selection) =>
            row.relationships.some(
              (summary) => summary.relationId === selection.relationId && summary.direction === selection.direction,
            ),
          ) &&
          required.includePaths.every((selection) =>
            row.relationshipPaths?.some((summary) => summary.pathId === selection.pathId),
          ) &&
          (!required.includeIdentities || row.identities !== undefined)) ||
        this.isKept(row.id),
    );
  }
  protected override get appearanceRequiresQuery() {
    return !this.hasRequiredData;
  }
  protected loadPresentation(params?: GetQueryParams, columns?: string[]): Promise<RecordPresentationResult> {
    return actionData(getRecordPresentationAction(this.presentation.typeId, params, columns));
  }
  protected async refreshAction(params?: GetQueryParams) {
    const bulkRefreshGeneration = this.bulkRefreshGeneration;
    const resolvesSavedView = !params || !("viewMode" in params);
    const columns = resolvesSavedView ? undefined : this.projectionColumns;
    const presentation = await this.loadPresentation(params, columns);
    this.loaded.set(presentation.result, { presentation, bulkRefreshGeneration });
    return presentation.result;
  }
}
