import type {
  CalculatedValue,
  RecordDto,
  RecordFieldView,
  RecordModelView,
  RecordRef,
  RecordScalar,
} from "@/features/records/record-model.schema";
import type { RecordQuery, RecordWriteWarning } from "@/features/records/record-query.schema";
import type { RecordQueryResult } from "@/features/records/record-query-result.schema";
import type { XlsxTargetLabels, XlsxTargetOption } from "@/features/data-transfer/import/xlsx/xlsx-mapping";
import type {
  XlsxExisting,
  XlsxImportMode,
  XlsxImportPort,
  XlsxImportSummary,
  XlsxIssue,
  XlsxLookups,
  XlsxPlanInput,
  XlsxPlannedRow,
} from "@/features/data-transfer/import/xlsx/xlsx-import-plan";
import type { XlsxNewRecords } from "@/features/data-transfer/import/xlsx/xlsx-linked-records";
import type { XlsxMember, XlsxRecordIndex } from "@/features/data-transfer/import/xlsx/xlsx-values";
import type { XlsxFileProblem, XlsxSheet, XlsxWorkbook } from "@/features/data-transfer/import/xlsx/xlsx-workbook";
import type { SpreadsheetLocale } from "@/features/data-transfer/spreadsheet/spreadsheet.schema";

import { action, computed, makeObservable, observable, runInAction } from "mobx";

import { captureApplicationError } from "@/core/errors/report-application-error";
import { hasWorkspaceChanged, notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { browserTimeZone } from "@/core/utils/time-zone";
import {
  autoMapXlsxColumns,
  duplicateXlsxTargets,
  joinXlsxNameColumns,
  xlsxTargetColumn,
  xlsxTargetOptions,
  XLSX_CHANNELS_KEY,
  XLSX_RECORD_ID_KEY,
  XLSX_SKIP_KEY,
} from "@/features/data-transfer/import/xlsx/xlsx-mapping";
import {
  parseXlsxRows,
  planXlsxImport,
  runXlsxImport,
  xlsxMissingFields,
  xlsxRequiredIssues,
  xlsxRowNotes,
} from "@/features/data-transfer/import/xlsx/xlsx-import-plan";
import { createXlsxLinkedRecords, xlsxNewNames } from "@/features/data-transfer/import/xlsx/xlsx-linked-records";
import { xlsxTimeZones } from "@/features/data-transfer/import/xlsx/xlsx-time-zone";
import { readSpreadsheetWorkbook, xlsxCellText } from "@/features/data-transfer/import/xlsx/xlsx-workbook";
import { matchOptionKey } from "@/features/data-transfer/spreadsheet/spreadsheet-values";

export type XlsxWizardStep = "file" | "mapping" | "preview" | "mode" | "result";

export const XLSX_WIZARD_STEPS: readonly XlsxWizardStep[] = ["file", "mapping", "preview", "mode", "result"];

export const XLSX_PREVIEW_ROWS = 10;

const QUERY_PAGE_SIZE = 500;

const QUERY_PAGE_LIMIT = 40;

const MEMBER_PAGE_SIZE = 100;

const CHOICE_PAGE_SIZE = 100;

const CHOICE_PAGE_LIMIT = 200;

export type XlsxWizardPorts = {
  queryRecords: (query: RecordQuery) => Promise<{ ok: true; data: RecordQueryResult } | { ok: false }>;
  listMembers: (page: number, pageSize: 100) => Promise<{ members: XlsxMember[]; totalPages: number }>;
  listChoices: (
    typeId: string,
    page: number,
    pageSize: 100,
  ) => Promise<{ ok: true; data: { records: XlsxChoice[]; total: number } } | { ok: false }>;
  readList: (typeId: string) => Promise<XlsxLinkedList | null>;
  importRecords: XlsxImportPort;
};

export type XlsxLinkedList = { label: string; nameFieldId: string | null };

export type XlsxPreviewValue = { field: RecordFieldView; value: RecordScalar };

export type XlsxChoice = { ref: RecordRef; title: CalculatedValue };

function choiceTitle(title: CalculatedValue): string | null {
  if (title.state !== "value") return null;
  const value = title.value;
  if (value.kind === "text" || value.kind === "select" || value.kind === "decimal") return value.value;
  if (value.kind === "textList") return value.value.join(", ");
  return null;
}

export class XlsxImportWizardStore {
  step: XlsxWizardStep = "file";
  fileName = "";
  workbook: XlsxWorkbook | null = null;
  sheetIndex = 0;
  mapping: string[] = [];
  problem: XlsxFileProblem | null = null;
  lookups: XlsxLookups | null = null;
  loading = false;
  mode: XlsxImportMode = "create";
  matchKey: string | null = null;
  processed = 0;
  total = 0;
  running = false;
  summary: XlsxImportSummary | null = null;
  createdInLists: Array<{ label: string; count: number }> = [];
  failure: "lookup" | null = null;
  phoneCountry: string | null;
  private lists = new Map<string, XlsxLinkedList>();
  private createsIn: string[] = [];
  private existing: XlsxExisting | null = null;
  private generation = 0;

  constructor(
    private model: RecordModelView,
    private typeId: string,
    private labels: XlsxTargetLabels,
    private ports: XlsxWizardPorts,
    private locale: SpreadsheetLocale,
    private likelyPhoneCountry: string | null = null,
    readonly timeZone: string = browserTimeZone(),
  ) {
    this.phoneCountry = likelyPhoneCountry;
    makeObservable<XlsxImportWizardStore, "model" | "existing" | "lists" | "createsIn" | "checkedRows">(this, {
      step: observable,
      fileName: observable,
      workbook: observable.ref,
      sheetIndex: observable,
      mapping: observable.ref,
      problem: observable,
      lookups: observable.ref,
      loading: observable,
      mode: observable,
      matchKey: observable,
      processed: observable,
      total: observable,
      running: observable,
      summary: observable.ref,
      createdInLists: observable.ref,
      failure: observable,
      phoneCountry: observable,
      model: observable.ref,
      existing: observable.ref,
      lists: observable.ref,
      createsIn: observable.ref,
      sheet: computed,
      options: computed,
      duplicates: computed,
      timeZones: computed,
      checkedRows: computed,
      previewRows: computed,
      unknownRecords: computed,
      phonesWithoutCountry: computed,
      missingFields: computed,
      leftOutColumns: computed,
      foreignRecordIds: computed,
      matchChoices: computed,
      stepNumber: computed,
      canAdvance: computed,
      reset: action,
      setModel: action,
      selectSheet: action,
      setTarget: action,
      setMatchKey: action,
      setCreatesIn: action,
      setPhoneCountry: action,
      back: action,
    });
  }

  get sheet() {
    return this.workbook?.sheets[this.sheetIndex] ?? null;
  }

  get options(): XlsxTargetOption[] {
    return xlsxTargetOptions(this.model, this.typeId, this.labels, this.sheet?.headers);
  }

  get duplicates(): string[] {
    return duplicateXlsxTargets(this.mapping);
  }

  get stepNumber() {
    return XLSX_WIZARD_STEPS.indexOf(this.step) + 1;
  }

  get timeZones(): Array<{ timeZone: string; columns: string[] }> {
    const sheet = this.sheet;
    if (!sheet) return [];
    const zones = xlsxTimeZones({
      model: this.model,
      headers: sheet.headers,
      rows: sheet.rows,
      mapping: this.mapping,
      options: this.options,
      timeZone: this.timeZone,
    });
    return [...new Set(zones.values())].map((timeZone) => ({
      timeZone,
      columns: this.options.flatMap(({ key, label }) => (zones.get(key) === timeZone ? [label] : [])),
    }));
  }

  private get checkedRows() {
    const sheet = this.sheet;
    if (!sheet || !this.lookups) return [];
    const input = this.planInput(sheet, this.lookups);
    const missingValues = xlsxRequiredIssues(input);
    return parseXlsxRows(input).map((parsed, index) => ({
      row: sheet.rows[index],
      issues: [
        ...parsed.issues,
        ...(this.updatesRecords ? [] : missingValues(parsed).filter((issue) => issue.columnIndex !== undefined)),
      ],
      notes: xlsxRowNotes(parsed),
      values: parsed.values,
      channelTexts: parsed.channelTexts,
      phonesWithoutCountry: parsed.phonesWithoutCountry,
    }));
  }

  get previewRows() {
    const columns = this.mapping.map((key) => this.previewTarget(key));
    return this.checkedRows.slice(0, XLSX_PREVIEW_ROWS).map(({ row, issues, notes, values, channelTexts }) => ({
      sheetRow: row.sheetRow,
      cells: columns.map((_, column) => channelTexts.get(column) || (row.cells[column] ?? null)),
      issues,
      notes: notes.filter(({ code, newRecordTypeId }) =>
        newRecordTypeId
          ? !this.createsIn.includes(newRecordTypeId)
          : code !== "invalidPhone" || !this.needsPhoneCountry,
      ),
      values: columns.map((read) => (read ? read(values) : null)),
    }));
  }

  get phonesWithoutCountry(): number {
    return this.checkedRows.reduce(
      (count, { issues, phonesWithoutCountry }) => count + (issues.length ? 0 : phonesWithoutCountry),
      0,
    );
  }

  private get needsPhoneCountry(): boolean {
    return !this.phoneCountry && this.phonesWithoutCountry > 0;
  }

  setPhoneCountry(country: string | null) {
    this.phoneCountry = country;
  }

  get unknownRecords() {
    const names = xlsxNewNames(this.checkedRows.flatMap(({ issues, notes }) => (issues.length ? [] : notes)));
    return [...names].map(([typeId, names]) => ({
      typeId,
      names,
      label: this.lists.get(typeId)?.label ?? "",
      creatable: Boolean(this.lists.get(typeId)?.nameFieldId),
      create: this.createsIn.includes(typeId),
    }));
  }

  setCreatesIn(typeId: string, create: boolean) {
    const others = this.createsIn.filter((id) => id !== typeId);
    this.createsIn = create ? [...others, typeId] : others;
  }

  private newRecords(rows: XlsxPlannedRow[]): XlsxNewRecords[] {
    const names = xlsxNewNames(rows.flatMap((row) => row.notes));
    return this.createsIn.flatMap((typeId) => {
      const nameFieldId = this.lists.get(typeId)?.nameFieldId;
      const listed = names.get(typeId);
      return nameFieldId && listed ? [{ typeId, nameFieldId, names: listed }] : [];
    });
  }

  private planInput(sheet: XlsxSheet, lookups: XlsxLookups): XlsxPlanInput {
    return {
      model: this.model,
      typeId: this.typeId,
      headers: sheet.headers,
      rows: sheet.rows,
      mapping: this.mapping,
      options: this.options,
      lookups,
      locale: this.locale,
      timeZone: this.timeZone,
      region: this.phoneCountry,
    };
  }

  private get updatesRecords(): boolean {
    return this.mode === "update" || (this.step !== "mode" && this.mapping.includes(XLSX_RECORD_ID_KEY));
  }

  get missingFields(): string[] {
    if (this.updatesRecords) return [];
    const { model, typeId, mapping, options } = this;
    return xlsxMissingFields({ model, typeId, mapping, options }).map((field) => field.label);
  }

  get leftOutColumns(): number[] {
    const sheet = this.sheet;
    if (!sheet) return [];
    const holdsText = (column: number) =>
      sheet.headers[column] || sheet.rows.some((row) => xlsxCellText(row.cells[column] ?? null));
    return this.mapping.flatMap((key, column) => (key === XLSX_SKIP_KEY && holdsText(column) ? [column] : []));
  }

  private previewTarget(key: string) {
    const target = this.options.find((option) => option.key === key)?.target;
    if (target?.kind !== "field" && target?.kind !== "rangePart") return null;
    const field = this.model.fields.find((candidate) => candidate.id === target.fieldId);
    if (!field) return null;
    return (values: Map<string, RecordScalar | null>): XlsxPreviewValue | null => {
      const value = values.get(field.id);
      if (!value || target.kind === "field") return value ? { field, value } : null;
      const bound = value.kind === "range" ? value[target.part] : null;
      const kind = field.valueType === "dateRange" ? "date" : "dateTime";
      return bound ? { field, value: { kind, value: bound } } : null;
    };
  }

  get foreignRecordIds(): boolean {
    const column = this.mapping.indexOf(XLSX_RECORD_ID_KEY);
    if (!this.sheet || column < 0 || !this.existing?.complete) return false;
    const known = new Set(this.existing.records.map((record) => record.ref.recordId));
    return !this.sheet.rows.some((row) => known.has(xlsxCellText(row.cells[column] ?? null).toLowerCase()));
  }

  get matchChoices(): XlsxTargetOption[] {
    const fields = new Map(this.model.fields.map((field) => [field.id, field]));
    return this.options.filter((option) => {
      if (xlsxTargetColumn(this.mapping, option.key) < 0) return false;
      if (option.target.kind === "recordId") return !this.foreignRecordIds;
      if (option.target.kind !== "field") return false;
      const field = fields.get(option.target.fieldId);
      return Boolean(field && !field.multiple && ["text", "url", "number"].includes(field.valueType));
    });
  }

  get canAdvance(): boolean {
    if (this.loading || this.running) return false;
    switch (this.step) {
      case "file":
        return Boolean(this.sheet);
      case "mapping":
        return this.duplicates.length === 0 && this.mapping.some((key) => key !== XLSX_SKIP_KEY);
      case "preview":
        return Boolean(this.lookups) && !this.needsPhoneCountry;
      case "mode":
        return this.mode === "create"
          ? this.missingFields.length === 0
          : this.matchChoices.some((choice) => choice.key === this.matchKey);
      case "result":
        return this.summary !== null;
    }
  }

  reset() {
    this.generation += 1;
    this.step = "file";
    this.fileName = "";
    this.workbook = null;
    this.sheetIndex = 0;
    this.mapping = [];
    this.problem = null;
    this.clearLookups();
    this.loading = false;
    this.mode = "create";
    this.matchKey = null;
    this.processed = 0;
    this.total = 0;
    this.running = false;
    this.summary = null;
    this.createdInLists = [];
    this.failure = null;
    this.phoneCountry = this.likelyPhoneCountry;
  }

  private clearLookups() {
    this.lookups = null;
    this.lists = new Map();
    this.createsIn = [];
    this.existing = null;
  }

  setModel(model: RecordModelView) {
    if (this.model.revision === model.revision) return;
    this.model = model;
    this.reset();
  }

  async load(name: string, buffer: Promise<ArrayBuffer>) {
    this.reset();
    const generation = this.generation;
    runInAction(() => {
      this.fileName = name;
      this.loading = true;
    });
    const result = await readSpreadsheetWorkbook(name, await buffer).catch((error: unknown) => {
      captureApplicationError(error);
      return { ok: false as const, problem: "unreadable" as const };
    });
    if (generation !== this.generation) return;
    runInAction(() => {
      this.loading = false;
      if (!result.ok) {
        this.problem = result.problem;
        return;
      }
      this.workbook = result.workbook;
      this.selectSheet(0);
    });
  }

  selectSheet(index: number) {
    const sheet = this.workbook?.sheets[index];
    if (!sheet) return;
    this.sheetIndex = index;
    this.mapping = autoMapXlsxColumns(sheet.headers, this.options, sheet.rows);
    this.clearLookups();
  }

  setTarget(column: number, key: string) {
    const chosen = [...this.mapping];
    chosen[column] = key;
    const next = this.sheet ? joinXlsxNameColumns(this.sheet.headers, this.options, this.sheet.rows, chosen) : chosen;
    this.mapping = next;
    this.clearLookups();
    if (this.matchKey && xlsxTargetColumn(next, this.matchKey) < 0) this.matchKey = null;
  }

  async setMode(mode: XlsxImportMode) {
    runInAction(() => (this.mode = mode));
    if (mode === "update") await this.prepareMatch();
  }

  private async prepareMatch() {
    if (this.mapping.includes(XLSX_RECORD_ID_KEY) && !this.existing) {
      if (this.loading) return;
      const generation = this.generation;
      runInAction(() => (this.loading = true));
      const existing = await this.loadRecords(this.typeId).catch((error: unknown) => {
        if (!notifyIfWorkspaceChanged(error)) captureApplicationError(error);
        return null;
      });
      if (generation !== this.generation) return;
      runInAction(() => {
        this.existing = existing;
        this.loading = false;
      });
    }
    runInAction(() => {
      if (!this.matchChoices.some((choice) => choice.key === this.matchKey)) this.matchKey = this.defaultMatchKey();
    });
  }

  setMatchKey(key: string) {
    this.matchKey = key;
  }

  back() {
    if (this.running) return;
    const index = XLSX_WIZARD_STEPS.indexOf(this.step);
    if (index > 0 && this.step !== "result") this.step = XLSX_WIZARD_STEPS[index - 1];
  }

  async advance(
    describeIssue: (issue: XlsxIssue) => string,
    describeWarning?: (warning: RecordWriteWarning) => string,
  ) {
    if (!this.canAdvance) return;
    if (this.step === "file") {
      runInAction(() => (this.step = "mapping"));
      return;
    }
    if (this.step === "mapping") {
      const generation = this.generation;
      runInAction(() => (this.loading = true));
      try {
        const { lookups, lists } = await this.loadLookups();
        if (generation !== this.generation || hasWorkspaceChanged()) return;
        runInAction(() => {
          this.lookups = lookups;
          this.lists = lists;
          this.createsIn = this.createsIn.filter((typeId) => lists.get(typeId)?.nameFieldId);
          this.step = "preview";
        });
      } finally {
        if (generation === this.generation) runInAction(() => (this.loading = false));
      }
      return;
    }
    if (this.step === "preview") {
      runInAction(() => (this.step = "mode"));
      if (this.mode === "update") await this.prepareMatch();
      return;
    }
    if (this.step === "mode" && !hasWorkspaceChanged()) await this.run(describeIssue, describeWarning);
  }

  private defaultMatchKey() {
    return (
      this.matchChoices.find((choice) => choice.target.kind === "recordId")?.key ?? this.matchChoices[0]?.key ?? null
    );
  }

  private async loadLookups(): Promise<{ lookups: XlsxLookups; lists: Map<string, XlsxLinkedList> }> {
    const mapped = this.mapping.flatMap((key) => this.options.find((option) => option.key === key) ?? []);
    const needsMembers = mapped.some(
      ({ target }) =>
        target.kind === "assignedTo" ||
        (target.kind === "field" &&
          this.model.fields.find((field) => field.id === target.fieldId)?.valueType === "member"),
    );
    const relations = new Map<string, XlsxRecordIndex | null>();
    const lists = new Map<string, XlsxLinkedList>();
    const [members] = await Promise.all([
      needsMembers ? this.loadMembers() : Promise.resolve([]),
      ...mapped.map(async ({ label, target }) => {
        if (target.kind !== "relationship") return;
        const { relationId, targetTypeId } = target;
        const index = await this.loadIndex(targetTypeId);
        const list = index?.complete ? await this.ports.readList(targetTypeId) : null;
        relations.set(relationId, index);
        lists.set(targetTypeId, {
          label: list?.label ?? label,
          nameFieldId: targetTypeId === this.typeId ? null : (list?.nameFieldId ?? null),
        });
      }),
    ]);
    return { lookups: { members, relations }, lists };
  }

  private async loadMembers(): Promise<XlsxMember[] | null> {
    try {
      const members: XlsxMember[] = [];
      for (let page = 1; page <= QUERY_PAGE_LIMIT; page += 1) {
        const result = await this.ports.listMembers(page, MEMBER_PAGE_SIZE);
        members.push(...result.members);
        if (page >= result.totalPages) break;
      }
      return members;
    } catch (error) {
      if (!notifyIfWorkspaceChanged(error)) captureApplicationError(error);
      return null;
    }
  }

  private async loadRecords(typeId: string): Promise<XlsxExisting | null> {
    const records: RecordDto[] = [];
    const singleLinks = this.model.relationships
      .filter(({ id, sourceCardinality }) => sourceCardinality === "one" && this.lookups?.relations.has(id))
      .map(({ id }) => ({ relationId: id, direction: "outgoing" as const, limit: 1 }));
    for (let page = 1; page <= QUERY_PAGE_LIMIT; page += 1) {
      const result = await this.ports.queryRecords({
        typeId,
        page,
        pageSize: QUERY_PAGE_SIZE,
        filters: [],
        relationships: [],
        sort: [],
        ...(this.mapping.includes(XLSX_CHANNELS_KEY) ? { includeIdentities: true } : {}),
        ...(singleLinks.length ? { includeRelationships: singleLinks } : {}),
      });
      if (!result.ok) return null;
      records.push(...result.data.records);
      if (records.length >= result.data.total || result.data.records.length === 0) return { records, complete: true };
    }
    return { records, complete: false };
  }

  private async loadIndex(typeId: string): Promise<XlsxRecordIndex | null> {
    const index: XlsxRecordIndex = { byTitle: new Map(), byId: new Map(), complete: false };
    let loaded = 0;
    for (let page = 1; page <= CHOICE_PAGE_LIMIT; page += 1) {
      const result = await this.ports.listChoices(typeId, page, CHOICE_PAGE_SIZE);
      if (!result.ok) return null;
      for (const choice of result.data.records) {
        index.byId.set(choice.ref.recordId, choice.ref);
        const title = choiceTitle(choice.title);
        const key = title ? matchOptionKey(title) : "";
        if (key) index.byTitle.set(key, [...(index.byTitle.get(key) ?? []), choice.ref]);
      }
      loaded += result.data.records.length;
      if (loaded >= result.data.total || result.data.records.length === 0) return { ...index, complete: true };
    }
    return index;
  }

  private async run(
    describeIssue: (issue: XlsxIssue) => string,
    describeWarning?: (warning: RecordWriteWarning) => string,
  ) {
    const sheet = this.sheet;
    const lookups = this.lookups;
    if (!sheet || !lookups) return;
    const generation = this.generation;
    runInAction(() => {
      this.step = "result";
      this.running = true;
      this.processed = 0;
      this.total = 0;
      this.summary = null;
      this.failure = null;
    });
    try {
      const existing = this.mode === "update" ? (this.existing ?? (await this.loadRecords(this.typeId))) : null;
      if (generation !== this.generation) return;
      if (this.mode === "update" && !existing) {
        if (!hasWorkspaceChanged()) runInAction(() => (this.failure = "lookup"));
        return;
      }
      const newId = () => crypto.randomUUID();
      const session = {
        schemaRevision: this.model.revision,
        sessionKey: newId(),
        now: new Date().toISOString(),
        importRecords: this.ports.importRecords,
      };
      const plan = (known: XlsxLookups) =>
        planXlsxImport(
          this.planInput(sheet, known),
          this.mode,
          this.mode === "update" ? this.matchKey : null,
          existing,
          newId,
          session.now,
        );
      const showProgress = (processed: number) => {
        if (generation === this.generation) runInAction(() => (this.processed = processed));
      };
      const planned = plan(lookups);
      const lists = this.newRecords(planned);
      const newRecordCount = lists.reduce((count, { names }) => count + names.length, 0);
      runInAction(() => (this.total = newRecordCount + planned.filter((row) => row.record).length));
      const linked = await createXlsxLinkedRecords({
        ...session,
        lists,
        relations: this.model.relationships,
        lookups,
        newId,
        onProgress: showProgress,
      });
      if (generation !== this.generation) return;
      const summary = await runXlsxImport({
        ...session,
        rows: lists.length ? plan(linked.lookups) : planned,
        mode: this.mode,
        typeId: this.typeId,
        describeIssue,
        describeWarning,
        onProgress: (processed) => showProgress(newRecordCount + processed),
        stopped: linked.stopped,
      });
      if (generation !== this.generation) return;
      runInAction(() => {
        this.summary = summary;
        this.createdInLists = [...linked.created].map(([typeId, count]) => ({
          label: this.lists.get(typeId)?.label ?? "",
          count,
        }));
      });
    } finally {
      if (generation === this.generation) runInAction(() => (this.running = false));
    }
  }
}
