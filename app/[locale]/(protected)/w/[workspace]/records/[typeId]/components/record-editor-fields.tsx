"use client";

import { RECORD_NAME_HEADING_CLASS } from "@/components/records/inline-edit-classes";
import { withFormulaReferences } from "@/features/records/formula-references";
import { useId, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { isRecordFieldWritable } from "@/features/records/record-input-value";
import { useTranslations } from "next-intl";
import { Camera, Link2, Sigma } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { RecordEditorStore } from "./record-editor.store";
import type { RecordField, RecordFieldView } from "@/features/records/record-model.schema";
import { EntityDetailFieldShell } from "@/components/entity-detail/entity-detail-field-shell";
import { RecordValue, useRecordValueFormat } from "@/components/records/record-value";
import { RecordFileCount } from "./record-file-input";
import { RecordInputField } from "./record-input-field";
import { FormattedTextField } from "@/components/editor/formatted-text-field";
import { ConfirmationSentenceView, referenceSentence } from "@/components/modal/confirmation-sentence";
import { RecordIdentityEditor } from "./record-identity-editor";
import { recordValueSource } from "@/features/records/record-value-source";
import type { RecordValueSourceKind } from "@/features/records/record-value-source";
import { EntityDetailDerivation } from "@/components/entity-detail/entity-detail-derivation";
import type { DerivationContext } from "@/components/entity-detail/entity-detail-derivation";
import { focusHref } from "@/components/focus/focus-href";
import { CalculationFlowView } from "@/app/[locale]/(protected)/w/[workspace]/configure/components/calculation-flow-editor";
import { recordDisplayName } from "@/features/records/record-display-name";
import { runUserAction } from "@/core/errors/report-application-error";
import { FormInput } from "@/components/forms/form-input";
import { cn } from "@/core/utils/cn";

const DERIVATION_ICONS = { calculation: Sigma, lookup: Link2, saved: Camera } as const;

export function recordNameField(store: RecordEditorStore) {
  return store.presentation.model.fields.find((field) => field.id === store.type?.primaryFieldId && !field.archived);
}

export const RecordNameHeading = observer(function RecordNameHeading({
  store,
  name,
  placeholder,
  className,
}: {
  store: RecordEditorStore;
  name: string;
  placeholder: string;
  className?: string;
}) {
  const field = recordNameField(store);
  const headingRef = useRef<HTMLDivElement>(null);
  const [fullNameShown, setFullNameShown] = useState(false);
  const result = store.record?.fields.find((value) => value.fieldId === field?.id)?.result;
  if (!field || result?.state === "restricted" || !isRecordFieldWritable(field)) {
    return (
      <h2
        className={cn(
          "min-w-0 flex-1 truncate text-lg font-semibold print:overflow-visible print:wrap-anywhere print:whitespace-normal",
          className,
        )}
      >
        {name}
      </h2>
    );
  }

  const value = String(store.getValue(`values.${field.id}`) ?? "");
  const showFullName = (open: boolean) => {
    const input = headingRef.current?.querySelector("input");
    if (!input) return setFullNameShown(false);
    setFullNameShown(open && input !== document.activeElement && input.scrollWidth > input.clientWidth);
  };

  return (
    <Tooltip open={fullNameShown && Boolean(value)} onOpenChange={showFullName}>
      <TooltipTrigger asChild>
        <div
          ref={headingRef}
          aria-level={2}
          className={cn(
            RECORD_NAME_HEADING_CLASS,
            "print:px-2 print:text-lg print:font-semibold print:wrap-anywhere print:*:hidden print:after:content-[attr(data-name)]",
            className,
          )}
          data-name={value}
          data-record-name-heading={field.id}
          role="heading"
          onFocusCapture={() => setFullNameShown(false)}
        >
          <FormInput
            aria-label={field.label}
            id={`values.${field.id}`}
            label={null}
            placeholder={placeholder}
            required={field.required}
          />
        </div>
      </TooltipTrigger>

      <TooltipContent className="max-w-md">{value}</TooltipContent>
    </Tooltip>
  );
});

export const RecordEditorField = observer(function RecordEditorField({
  store,
  field,
}: {
  store: RecordEditorStore;
  field: RecordFieldView;
}) {
  const t = useTranslations();
  const valueFormat = useRecordValueFormat();
  const id = `values.${field.id}`;
  const inputId = `${id}-${useId()}`;
  const result = store.record?.fields.find((value) => value.fieldId === field.id)?.result;
  const restricted = result?.state === "restricted";
  const captureStaged = store.form.captureFieldIds.includes(field.id);
  const captureAction =
    store.record && !store.isReadOnly && field.behavior.kind === "snapshot" && field.behavior.capture === "explicit" ? (
      <Button
        aria-label={t(captureStaged ? "RecordModel.captureOnSaveField" : "RecordModel.captureValueField", {
          field: field.label,
        })}
        aria-pressed={captureStaged}
        disabled={store.isLoading}
        size="sm"
        type="button"
        variant="ghost"
        onClick={() => store.toggleCapture(field.id)}
      >
        <Camera aria-hidden className="size-3.5" />

        {t(captureStaged ? "RecordModel.captureOnSave" : "RecordModel.captureValue")}
      </Button>
    ) : null;
  if (field.valueType === "channels") return <RecordIdentityEditor field={field} store={store} />;
  const permissionReadOnly = store.isPermissionReadOnly;
  const derivationLabel = (kind: RecordValueSourceKind) =>
    kind === "calculation"
      ? t("RecordModel.derivation.calculation", { field: field.label })
      : kind === "lookup"
        ? t("RecordModel.derivation.lookup", { field: field.label })
        : t("RecordModel.derivation.saved", { field: field.label });
  if (restricted || !isRecordFieldWritable(field)) {
    if (!store.record) return null;
    if (result?.state === "value" && result.value.kind === "richText") {
      return (
        <EntityDetailFieldShell action={captureAction} fieldId={field.id} label={field.label}>
          <FormattedTextField readOnly data={JSON.parse(result.value.documentJson) as object} label={field.label} />
        </EntityDetailFieldShell>
      );
    }
    const model = withFormulaReferences(store.presentation.model, store.presentation.formulaReferences);
    const source = restricted ? null : recordValueSource({ model, field, t, format: valueFormat });
    const lookup = source?.lookup;
    const linked = lookup
      ? store.record.relationships.find(
          (summary) => summary.relationId === lookup.relationId && summary.direction === lookup.direction,
        )?.records
      : undefined;
    const target = linked?.length === 1 ? linked[0] : null;
    const targetName = target
      ? recordDisplayName(target.title, store.presentation.linkLabels[target.ref.typeId], t)
      : field.label;
    const sentence = (derivation?: DerivationContext) =>
      referenceSentence(source?.segments ?? [], (reference) =>
        reference.kind === "list" && target
          ? {
              label: t("RecordModel.openRecord", { name: targetName }),
              onOpen: (trigger) => {
                derivation?.close();
                runUserAction(() =>
                  store.rootStore.recordWorkspaceStore.open(target.ref, derivation?.anchor ?? trigger),
                );
              },
            }
          : null,
      );
    return (
      <EntityDetailFieldShell
        action={restricted ? null : captureAction}
        derivation={
          source ? (
            <EntityDetailDerivation
              configureHref={
                store.presentation.canManageSchema
                  ? focusHref({ kind: "field", id: field.id, typeId: field.typeId })
                  : null
              }
              icon={DERIVATION_ICONS[source.kind]}
              label={derivationLabel(source.kind)}
            >
              {(context) => (
                <div data-field-derivation-view={field.id}>
                  {source.kind === "calculation" && field.behavior.kind !== "input" && field.behavior.expression ? (
                    <CalculationFlowView field={field as RecordField} model={store.presentation.model} />
                  ) : (
                    <ConfirmationSentenceView sentence={sentence(context)} />
                  )}
                </div>
              )}
            </EntityDetailDerivation>
          ) : undefined
        }
        fieldId={field.id}
        label={field.label}
        locked={restricted}
        value={
          <RecordValue
            field={field}
            files={store.record.files}
            members={store.record.memberUsers}
            result={result}
            wrap={field.valueType === "address" || field.valueType === "text"}
          />
        }
      />
    );
  }
  return (
    <EntityDetailFieldShell
      action={captureAction}
      fieldId={field.id}
      inputId={field.valueType === "richText" ? undefined : inputId}
      label={field.label}
      labelSuffix={field.valueType === "file" ? <RecordFileCount id={id} /> : undefined}
      locked={permissionReadOnly}
      required={field.required}
    >
      <RecordInputField
        collapsibleText
        field={field}
        files={store.record?.files}
        id={id}
        inputId={inputId}
        label={null}
        members={store.record?.memberUsers}
      />
    </EntityDetailFieldShell>
  );
});
