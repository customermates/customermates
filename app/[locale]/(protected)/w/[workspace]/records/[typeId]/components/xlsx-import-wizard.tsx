"use client";

import type { XlsxCell } from "@/features/data-transfer/import/xlsx/xlsx-workbook";
import type { XlsxImportWizardStore, XlsxPreviewValue } from "./xlsx-import-wizard.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormAutocompleteCountry } from "@/components/forms/form-autocomplete-country";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { RecordValue, useRecordValueFormat } from "@/components/records/record-value";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WizardProgress } from "@/components/shared/wizard-progress";
import { runUserAction } from "@/core/errors/report-application-error";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { XLSX_SKIP_KEY } from "@/features/data-transfer/import/xlsx/xlsx-mapping";
import { xlsxCellText } from "@/features/data-transfer/import/xlsx/xlsx-workbook";
import { XLSX_WIZARD_STEPS } from "./xlsx-import-wizard.store";
import { useXlsxImportText } from "./use-xlsx-import-text";

const FAILURE_DISPLAY_LIMIT = 200;

const LEFT_OUT_DISPLAY_LIMIT = 20;

const NAME_DISPLAY_LIMIT = 10;

function columnName(index: number): string {
  let remaining = index + 1;
  let name = "";
  while (remaining > 0) {
    const modulo = (remaining - 1) % 26;
    name = String.fromCharCode(65 + modulo) + name;
    remaining = Math.floor((remaining - modulo) / 26);
  }
  return name;
}

function useColumnTitle(store: XlsxImportWizardStore) {
  const t = useTranslations();
  return (column: number) =>
    store.sheet?.headers[column] || t("DataTransfer.xlsxImport.column", { name: columnName(column) });
}

function useShortList() {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  return (entries: string[], limit: number) =>
    entries.length > limit
      ? `${entries.slice(0, limit).join(", ")} ${t("DataTransfer.xlsxImport.more", { count: entries.length - limit })}`
      : intlStore.formatList(entries);
}

const XlsxPreviewText = observer(function XlsxPreviewText({
  cell,
  preview,
}: {
  cell: XlsxCell;
  preview: XlsxPreviewValue | null;
}) {
  const valueFormat = useRecordValueFormat();
  if (!preview) return xlsxCellText(cell);
  const { field, value } = preview;
  switch (value.kind) {
    case "decimal":
      return valueFormat.decimal(value.value, { currency: value.currency });
    case "boolean":
    case "date":
    case "dateTime":
    case "range":
    case "select":
    case "selectList":
      return <RecordValue field={field} result={{ state: "value", value }} />;
    default:
      return xlsxCellText(cell);
  }
});

const XlsxMissingFields = observer(function XlsxMissingFields({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const fields = store.missingFields;
  if (!fields.length) return null;
  return (
    <p className="text-sm text-destructive" role="alert">
      {t("DataTransfer.xlsxImport.missingFields", { count: fields.length, fields: intlStore.formatList(fields) })}
    </p>
  );
});

const XlsxLeftOutColumns = observer(function XlsxLeftOutColumns({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const shortList = useShortList();
  const columnTitle = useColumnTitle(store);
  const columns = store.leftOutColumns.map(columnTitle);
  if (!columns.length) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="xlsx-import-left-out">
      {t("DataTransfer.xlsxImport.leftOut", {
        count: columns.length,
        columns: shortList(columns, LEFT_OUT_DISPLAY_LIMIT),
      })}
    </p>
  );
});

const XlsxUnknownRecords = observer(function XlsxUnknownRecords({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const shortList = useShortList();
  return store.unknownRecords.map(({ typeId, label, names, creatable, create }, index) => {
    const id = index ? `xlsx-import-create-companies-${index}` : "xlsx-import-create-companies";
    const count = names.length;
    return (
      <div key={typeId} className="flex items-start gap-2">
        {creatable && (
          <Checkbox
            aria-describedby={`${id}-names`}
            checked={create}
            id={id}
            onCheckedChange={(checked) => store.setCreatesIn(typeId, checked === true)}
          />
        )}

        <div className="min-w-0 space-y-1">
          {creatable && (
            <Label className="leading-snug" htmlFor={id}>
              {t("DataTransfer.xlsxImport.createIn", { count, list: label })}
            </Label>
          )}

          <p className="text-sm break-words text-muted-foreground" id={`${id}-names`}>
            {t("DataTransfer.xlsxImport.notInList", {
              count,
              list: label,
              names: shortList(
                names.map((text) => t("CreatePalette.quoted", { text })),
                NAME_DISPLAY_LIMIT,
              ),
            })}

            {!create && ` ${t("DataTransfer.xlsxImport.linksStayEmpty")}`}
          </p>
        </div>
      </div>
    );
  });
});

const XlsxPhoneCountry = observer(function XlsxPhoneCountry({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const count = store.phonesWithoutCountry;
  if (!count) return null;
  return (
    <FormAutocompleteCountry
      required
      id="xlsx-import-phone-country"
      label={t("DataTransfer.xlsxImport.phoneCountry", { count })}
      value={store.phoneCountry ?? ""}
      onValueChange={(country) => store.setPhoneCountry(typeof country === "string" ? country : null)}
    />
  );
});

const XlsxTimeZones = observer(function XlsxTimeZones({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  return store.timeZones.map(({ timeZone, columns }) => (
    <p key={timeZone} className="text-sm text-muted-foreground">
      {t("DataTransfer.xlsxImport.timeZone", { columns: intlStore.formatList(columns), timeZone })}

      {timeZone !== store.timeZone && ` ${t("DataTransfer.xlsxImport.timeZoneShown", { timeZone: store.timeZone })}`}
    </p>
  ));
});

export const XlsxImportWizard = observer(function XlsxImportWizard({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const text = useXlsxImportText();
  const describe = text.issue;
  const sheet = store.sheet;
  const previewRows = store.step === "preview" ? store.previewRows : [];
  const problems = previewRows.filter((row) => row.issues.length > 0).length;
  const stepTitle = text.step(store.step);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium">
            {t("DataTransfer.xlsxImport.progress", { current: store.stepNumber, total: XLSX_WIZARD_STEPS.length })}

            {" · "}

            {stepTitle}
          </p>

          {["mapping", "preview", "mode"].includes(store.step) && (
            <Button disabled={store.loading} size="sm" type="button" variant="ghost" onClick={() => store.back()}>
              {t("Common.actions.back")}
            </Button>
          )}
        </div>

        <WizardProgress
          current={store.stepNumber}
          label={t("DataTransfer.xlsxImport.stepsLabel")}
          total={XLSX_WIZARD_STEPS.length}
          valueText={stepTitle}
        />
      </div>

      {store.problem && (
        <p className="text-sm text-destructive" role="alert">
          {text.problem(store.problem)}
        </p>
      )}

      {store.step === "file" && store.workbook && sheet && (
        <div className="space-y-3">
          {store.workbook.sheets.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium" id="xlsx-import-sheet-label">
                {t("DataTransfer.xlsxImport.sheet")}
              </p>

              <Select value={String(store.sheetIndex)} onValueChange={(value) => store.selectSheet(Number(value))}>
                <SelectTrigger aria-labelledby="xlsx-import-sheet-label" className="w-full" id="xlsx-import-sheet">
                  <SelectValue />
                </SelectTrigger>

                <SelectContent>
                  {store.workbook.sheets.map((candidate, index) => (
                    <SelectItem key={candidate.name} value={String(index)}>
                      {candidate.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <p className="text-sm text-muted-foreground">
            {t("DataTransfer.xlsxImport.sheetSummary", {
              sheet: sheet.name,
              rows: sheet.rows.length,
              columns: sheet.headers.length,
            })}
          </p>
        </div>
      )}

      {store.step === "mapping" && sheet && <XlsxMappingStep store={store} />}

      {store.step === "preview" && sheet && (
        <div className="space-y-3">
          <XlsxMissingFields store={store} />

          <XlsxUnknownRecords store={store} />

          <XlsxPhoneCountry store={store} />

          {(problems > 0 || !store.missingFields.length) && (
            <p className="text-sm text-muted-foreground">
              {t("DataTransfer.xlsxImport.previewHint", { count: problems, rows: previewRows.length })}
            </p>
          )}

          <XlsxLeftOutColumns store={store} />

          <XlsxTimeZones store={store} />

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("DataTransfer.xlsxImport.row")}</TableHead>

                {store.mapping.map((key, column) =>
                  key === XLSX_SKIP_KEY ? null : (
                    <TableHead key={column}>
                      {store.options.find((option) => option.key === key)?.label ?? sheet.headers[column]}
                    </TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>

            <TableBody>
              {previewRows.map(({ sheetRow, cells, issues, notes, values }) => (
                <TableRow key={sheetRow} data-invalid={issues.length > 0 ? "true" : undefined}>
                  <TableCell className="align-top text-muted-foreground">{sheetRow}</TableCell>

                  {store.mapping.map((key, column) => {
                    if (key === XLSX_SKIP_KEY) return null;
                    const issue = issues.find((candidate) => candidate.columnIndex === column);
                    return (
                      <TableCell key={column} className="max-w-60 align-top whitespace-normal wrap-anywhere">
                        <span className="line-clamp-2">
                          <XlsxPreviewText cell={cells[column]} preview={issue ? null : values[column]} />
                        </span>

                        {issue && <span className="block text-xs text-destructive">{describe(issue)}</span>}

                        {notes
                          .filter((note) => note.columnIndex === column)
                          .map((note) => (
                            <span key={note.value} className="block text-xs text-warning-soft-foreground">
                              {describe(note)}
                            </span>
                          ))}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {store.step === "mode" && (
        <div className="space-y-4">
          <SegmentedControl
            items={[
              { value: "create", label: t("DataTransfer.xlsxImport.create"), controls: false },
              { value: "update", label: t("DataTransfer.xlsxImport.update"), controls: false },
            ]}
            label={t("DataTransfer.recordImport.mode")}
            value={store.mode}
            onValueChange={(mode) => runUserAction(() => store.setMode(mode))}
          />

          {store.mode === "update" && store.foreignRecordIds && (
            <p className="text-sm text-muted-foreground">{t("DataTransfer.xlsxImport.foreignRecordIds")}</p>
          )}

          {store.mode === "update" &&
            !store.loading &&
            (store.matchChoices.length ? (
              <div className="space-y-1.5">
                <p className="text-sm font-medium" id="xlsx-import-match-label">
                  {t("DataTransfer.xlsxImport.matchBy")}
                </p>

                <Select value={store.matchKey ?? undefined} onValueChange={(key) => store.setMatchKey(key)}>
                  <SelectTrigger aria-labelledby="xlsx-import-match-label" className="w-full" id="xlsx-import-match">
                    <SelectValue />
                  </SelectTrigger>

                  <SelectContent>
                    {store.matchChoices.map((choice) => (
                      <SelectItem key={choice.key} value={choice.key}>
                        {choice.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <p className="text-sm text-muted-foreground">{t("DataTransfer.xlsxImport.matchHint")}</p>
              </div>
            ) : (
              <p className="text-sm text-destructive" role="alert">
                {t("DataTransfer.xlsxImport.noMatchColumn")}
              </p>
            ))}

          <XlsxMissingFields store={store} />

          {store.mode === "create" && !store.missingFields.length && (
            <p className="text-sm text-muted-foreground">{t("DataTransfer.xlsxImport.createHint")}</p>
          )}
        </div>
      )}

      {store.step === "result" && <XlsxResultStep store={store} />}
    </div>
  );
});

const XlsxMappingStep = observer(function XlsxMappingStep({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const columnTitle = useColumnTitle(store);
  const sheet = store.sheet;
  if (!sheet) return null;
  const fields = store.options.filter((option) =>
    ["field", "namePart", "nameParts", "rangePart", "addressPart", "channels"].includes(option.target.kind),
  );
  const relationships = store.options.filter((option) => option.target.kind === "relationship");
  const other = store.options.filter(
    (option) => option.target.kind === "assignedTo" || option.target.kind === "recordId",
  );

  return (
    <div className="space-y-3">
      <XlsxMissingFields store={store} />

      <p className="text-sm text-muted-foreground">{t("DataTransfer.xlsxImport.mappingHint")}</p>

      <XlsxLeftOutColumns store={store} />

      <ul className="space-y-3">
        {sheet.headers.map((_, column) => {
          const key = store.mapping[column] ?? XLSX_SKIP_KEY;
          const samples = sheet.rows
            .map((row) => xlsxCellText(row.cells[column] ?? null))
            .filter(Boolean)
            .slice(0, 2);
          const labelId = `xlsx-import-column-${column}`;
          const targetId = `xlsx-import-target-${column}`;
          const duplicate = key !== XLSX_SKIP_KEY && store.duplicates.includes(key);
          const error = duplicate ? t("DataTransfer.xlsxImport.duplicate") : undefined;
          return (
            <li key={column} className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" id={labelId}>
                  {columnTitle(column)}
                </p>

                {samples.length > 0 && <p className="truncate text-xs text-muted-foreground">{samples.join(", ")}</p>}
              </div>

              <div className="min-w-0 space-y-1">
                <Select value={key} onValueChange={(next) => store.setTarget(column, next)}>
                  <SelectTrigger
                    aria-describedby={fieldDescribedBy(targetId, error)}
                    aria-invalid={duplicate}
                    aria-labelledby={labelId}
                    className="w-full"
                    id={targetId}
                  >
                    <SelectValue />
                  </SelectTrigger>

                  <SelectContent>
                    <SelectItem value={XLSX_SKIP_KEY}>{t("DataTransfer.xlsxImport.skip")}</SelectItem>

                    {fields.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>{t("DataTransfer.xlsxImport.fields")}</SelectLabel>

                        {fields.map((option) => (
                          <SelectItem key={option.key} value={option.key}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}

                    {relationships.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>{t("DataTransfer.xlsxImport.relationships")}</SelectLabel>

                        {relationships.map((option) => (
                          <SelectItem key={option.key} value={option.key}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}

                    <SelectGroup>
                      <SelectLabel>{t("DataTransfer.xlsxImport.other")}</SelectLabel>

                      {other.map((option) => (
                        <SelectItem key={option.key} value={option.key}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>

                <FormFieldNotes domId={targetId} error={error} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

function RowReasonsTable({ rows, more }: { rows: Array<{ sheetRow: number; reasons: string[] }>; more: string }) {
  const t = useTranslations();
  return (
    <div className="space-y-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("DataTransfer.xlsxImport.row")}</TableHead>

            <TableHead>{t("DataTransfer.xlsxImport.reason")}</TableHead>
          </TableRow>
        </TableHeader>

        <TableBody>
          {rows.slice(0, FAILURE_DISPLAY_LIMIT).map((row) => (
            <TableRow key={row.sheetRow}>
              <TableCell className="align-top text-muted-foreground">{row.sheetRow}</TableCell>

              <TableCell className="whitespace-normal">{row.reasons.join(" ")}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {rows.length > FAILURE_DISPLAY_LIMIT && <p className="text-xs text-muted-foreground">{more}</p>}
    </div>
  );
}

const XlsxResultStep = observer(function XlsxResultStep({ store }: { store: XlsxImportWizardStore }) {
  const t = useTranslations();
  const summary = store.summary;

  if (store.failure) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {t("DataTransfer.xlsxImport.lookupFailed")}
      </p>
    );
  }

  if (!summary) {
    return (
      <div aria-live="polite" className="space-y-2">
        <p className="text-sm">
          {t("DataTransfer.xlsxImport.importing", { processed: store.processed, total: store.total })}
        </p>

        <WizardProgress
          current={store.total ? store.processed : 0}
          label={t("DataTransfer.xlsxImport.importProgress")}
          total={Math.max(store.total, 1)}
          valueText={t("DataTransfer.xlsxImport.importing", { processed: store.processed, total: store.total })}
        />
      </div>
    );
  }

  return (
    <div aria-live="polite" className="space-y-3">
      <ul className="space-y-1 text-sm" data-testid="xlsx-import-summary">
        <li>{t("DataTransfer.xlsxImport.created", { count: summary.created })}</li>

        {store.createdInLists.map(({ label, count }) => (
          <li key={label}>{t("DataTransfer.xlsxImport.createdIn", { count, list: label })}</li>
        ))}

        <li>{t("DataTransfer.xlsxImport.updated", { count: summary.updated })}</li>

        <li>{t("DataTransfer.xlsxImport.skipped", { count: summary.skipped })}</li>

        <li className={summary.failed.length ? "text-destructive" : undefined}>
          {t("DataTransfer.xlsxImport.failed", { count: summary.failed.length })}
        </li>

        {summary.warned.length > 0 && (
          <li className="text-warning-soft-foreground">
            {t("DataTransfer.xlsxImport.warned", { count: summary.warned.length })}
          </li>
        )}
      </ul>

      {summary.failed.length > 0 && (
        <RowReasonsTable
          more={t("DataTransfer.xlsxImport.moreFailures", { count: summary.failed.length - FAILURE_DISPLAY_LIMIT })}
          rows={summary.failed}
        />
      )}

      {summary.warned.length > 0 && (
        <div data-testid="xlsx-import-warnings">
          <RowReasonsTable
            more={t("DataTransfer.xlsxImport.moreWarnings", { count: summary.warned.length - FAILURE_DISPLAY_LIMIT })}
            rows={summary.warned}
          />
        </div>
      )}
    </div>
  );
});
