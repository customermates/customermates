import { aggregateOf, linkedExpression, linkedFlow, linkedTypeIds } from "@/features/records/calculation-sentence";
import { omit } from "lodash";
import { action, makeObservable, observable, toJS } from "mobx";

import type { RootStore } from "@/core/stores/root.store";
import type { CalculationExpression, RecordField, RecordModelView } from "@/features/records/record-model.schema";
import type { ConfigurationChange, ConfigurationPreview } from "@/features/records/configuration.schema";

import { ModelChangeStore } from "./model-change.store";
import { isResolvedField } from "./configure-model";
import {
  UNSET,
  VALUE_SOURCES,
  calculationBehavior,
  calculationDraft,
  calculationIssues,
  derivedValueType,
  expressionAt,
  issueText,
  relationshipChoices,
  withAggregate,
  type CalculationSource,
  type CalculationUpdates,
  type ExpressionPath,
  type FlowIssue,
  type ValueSource,
} from "./calculation-flow";
import {
  moveOption,
  optionColumnsFromField,
  optionsWithAttributes,
  wrongNumberCells,
  type OptionAttributeColumn,
  type OptionDraft,
} from "./field-option-columns";
import { recordValueIssueMessage } from "../../records/[typeId]/components/record-value-issue-message";
import { recordDraftValue, recordInputValue } from "@/features/records/record-input-value";
import {
  CLICK_ACTION_VALUE_TYPES,
  MULTIPLE_VALUE_TYPES,
  calculationResultType,
  expressionOwnLinks,
  expressionRelationshipDependencies,
} from "@/features/records/record-model-validation";
import { recordChannelsField } from "@/features/records/record-channels";

const initial = () => ({
  id: undefined as string | undefined,
  label: "",
  valueType: "text" as RecordField["valueType"],
  source: "input" as ValueSource,
  required: false,
  multiple: false,
  providerAvatar: false,
  currency: "eur",
  decimalPlaces: "",
  onClick: "open" as "open" | "copy",
  expression: UNSET,
  updates: "live" as CalculationUpdates,
  triggerFieldId: "",
  triggerValue: undefined as unknown,
  hasDefaultValue: false,
  defaultValue: undefined as unknown,
  publishedSummary: false,
  allowManualOverride: false as boolean | undefined,
  choices: { columns: [] as OptionAttributeColumn[], options: [] as OptionDraft[] },
});
export class FieldModalStore extends ModelChangeStore<ReturnType<typeof initial>> {
  typeId = "";
  original: RecordField | null = null;
  private definitionId: string = crypto.randomUUID();
  private publication: { signature: string; operations: ConfigurationChange["operations"] } | null = null;
  constructor(
    root: RootStore,
    model: RecordModelView,
    completed: (preview: ConfigurationPreview) => Promise<void>,
    canPublishSummary = false,
    onModelRefreshed?: (model: RecordModelView) => void,
  ) {
    super(root, initial(), model, completed, canPublishSummary, onModelRefreshed);
    makeObservable(this, {
      typeId: observable,
      original: observable.ref,
      edit: action,
      addOption: action,
      removeOption: action,
      moveOption: action,
      addAttributeColumn: action,
      renameAttributeColumn: action,
      removeAttributeColumn: action,
      chooseValueType: action,
      applyCalculationDraft: action,
    });
  }
  get canPublishSummary() {
    return this.canRenewSummaries;
  }
  edit = (
    model: RecordModelView,
    typeId: string,
    field: RecordField | null,
    preset: Partial<Pick<ReturnType<typeof initial>, "source" | "valueType" | "label">> = {},
  ) => {
    this.resetModel(model);
    this.typeId = typeId;
    this.original = field;
    this.definitionId = field?.id ?? crypto.randomUUID();
    this.publication = null;
    this.onInitOrRefresh(
      field
        ? {
            ...initial(),
            id: field.id,
            label: field.label,
            valueType: field.valueType,
            source: field.behavior.kind === "input" ? "input" : calculationDraft(field.behavior).source,
            required: field.required,
            multiple: field.multiple ?? false,
            publishedSummary: field.publishedSummary,
            decimalPlaces: field.format?.decimalPlaces?.toString() ?? "",
            currency: field.format?.currency?.toLowerCase() ?? initial().currency,
            onClick: field.format?.onClick ?? "open",
            providerAvatar: field.format?.providerAvatar ?? false,
            ...(field.behavior.kind === "input"
              ? {
                  hasDefaultValue: field.behavior.defaultValue !== undefined && field.behavior.defaultValue !== null,
                  defaultValue: recordDraftValue(field.behavior.defaultValue),
                }
              : { expression: field.behavior.expression }),
            ...(field.behavior.kind === "snapshot"
              ? {
                  updates: field.behavior.capture,
                  allowManualOverride: field.behavior.allowManualOverride,
                  triggerFieldId: field.behavior.triggerFieldId ?? "",
                  triggerValue: recordDraftValue(field.behavior.triggerValue),
                }
              : {}),
            choices: optionColumnsFromField(field.options),
          }
        : {
            ...initial(),
            ...preset,
          },
    );
    this.open();
  };
  get isChannels() {
    return this.form.valueType === "channels";
  }
  get lockedType() {
    return Boolean(this.original) && (this.isChannels || this.original?.valueType === "file");
  }
  get canChooseFile() {
    return !this.original || this.original.valueType === "file";
  }
  get sourceOptions(): readonly ValueSource[] {
    if (this.form.valueType === "file" || (this.form.valueType === "select" && this.form.multiple)) return ["input"];
    if (this.form.valueType === "address")
      return VALUE_SOURCES.filter((source) => source === "input" || source === "lookup");
    return VALUE_SOURCES;
  }
  get canChooseChannels() {
    const type = this.model.types.find((candidate) => candidate.id === this.typeId);
    return !this.original && Boolean(type && !type.embedded) && !recordChannelsField(this.model, this.typeId);
  }
  get providerAvatarAvailable() {
    const fieldId = this.model.capabilities
      .find((binding) => binding.kind === "avatar" && binding.typeId === this.typeId)
      ?.fields.find((field) => field.role === "image")?.fieldId;
    return this.model.fields.some(
      (field) => field.id === fieldId && !field.archived && field.behavior.kind === "input",
    );
  }
  get pictureListLabel() {
    if (
      !this.original ||
      !this.model.capabilities.some(
        (binding) =>
          binding.kind === "avatar" &&
          binding.typeId === this.typeId &&
          binding.fields.some((field) => field.role === "image" && field.fieldId === this.original?.id),
      )
    )
      return undefined;
    return this.model.types.find((type) => type.id === this.typeId)?.pluralLabel;
  }
  get recordNameListLabel() {
    if (!this.original) return undefined;
    return this.model.types.find((type) => type.primaryFieldId === this.original?.id)?.pluralLabel;
  }
  protected projectLatestModel(model: RecordModelView) {
    if (!model.types.some((type) => type.id === this.typeId)) return null;
    this.publication = null;
    if (!this.original) return toJS(this.savedState);
    const latest = model.fields.find((field) => field.id === this.original?.id);
    if (!latest || !isResolvedField(latest)) return null;
    const projected = new FieldModalStore(this.rootStore, model, async () => {}, this.canPublishSummary);
    projected.edit(model, latest.typeId, latest);
    this.typeId = latest.typeId;
    this.original = latest;
    this.definitionId = latest.id;
    return toJS(projected.form);
  }
  addOption = () => {
    this.form.choices.options.push({
      id: crypto.randomUUID(),
      label: "",
      color: "secondary",
      cells: {},
    });
    this.setPreview(null);
  };
  chooseValueType = (choice: string) => {
    const multiple = choice === "multiSelect";
    const fromChoice = this.form.valueType === "select" && (choice === "select" || multiple);
    const previous = fromChoice ? toJS(this.form.defaultValue) : undefined;
    const hadDefault = this.form.hasDefaultValue;
    this.onChange("valueType", multiple ? "select" : choice);
    this.onChange("multiple", multiple);
    if (multiple) this.onChange("source", "input");
    if (!fromChoice || !hadDefault || previous === undefined) return;
    const ids = Array.isArray(previous) ? previous.map(String) : [String(previous)];
    if (!multiple && ids.length > 1) return;
    this.onChange("hasDefaultValue", true);
    this.onChange("defaultValue", multiple ? ids : ids[0]);
  };
  removeOption = (id: string) => {
    this.onChange(
      "choices.options",
      this.form.choices.options.filter((option) => option.id !== id),
    );
  };
  moveOption = (activeId: string, overId: string) => {
    this.onChange("choices.options", moveOption(this.form.choices.options, activeId, overId));
  };
  addAttributeColumn = (key: string, type: OptionAttributeColumn["type"]) => {
    this.onChange("choices.columns", [
      ...this.form.choices.columns,
      { id: crypto.randomUUID(), key: key.trim(), type },
    ]);
  };
  renameAttributeColumn = (id: string, key: string) => {
    this.onChange(
      "choices.columns",
      this.form.choices.columns.map((column) => (column.id === id ? { ...column, key: key.trim() } : column)),
    );
  };
  removeAttributeColumn = (id: string) => {
    this.form.choices.options = this.form.choices.options.map((option) => ({
      ...option,
      cells: omit(option.cells, id),
    }));
    this.onChange(
      "choices.columns",
      this.form.choices.columns.filter((column) => column.id !== id),
    );
  };
  get inputDefinition(): RecordField {
    return {
      id: this.definitionId,
      typeId: this.typeId,
      label: this.form.label,
      valueType: this.form.valueType,
      behavior: { kind: "input" },
      required: false,
      multiple: MULTIPLE_VALUE_TYPES.includes(this.form.valueType) && this.form.multiple,
      archived: false,
      publishedSummary: false,
      position: this.original?.position ?? 0,
      format: { currency: this.form.valueType === "currency" ? this.form.currency.toUpperCase() : null },
      options: optionsWithAttributes(this.form.choices.columns, this.form.choices.options),
    };
  }
  get isCalculated() {
    return this.form.source !== "input";
  }
  get calculationSource(): CalculationSource {
    return this.form.source === "input" ? "formula" : this.form.source;
  }
  get derivedType() {
    const derived = this.isCalculated ? derivedValueType(this.form.expression, this.typeId, this.model) : null;
    if (derived?.valueType === "text" && this.form.valueType === "url")
      return { ...derived, valueType: this.form.valueType };
    return derived;
  }
  get valueType(): RecordField["valueType"] {
    return this.derivedType?.valueType ?? this.form.valueType;
  }
  get calculationIssues() {
    return this.isCalculated
      ? calculationIssues(this.calculationSource, this.form.expression, this.typeId, this.model)
      : [];
  }
  get linkedTypeIds() {
    return [
      ...new Set(
        this.isCalculated
          ? [...expressionRelationshipDependencies(this.form.expression)].flatMap((relationId) => {
              const relation = this.model.relationships.find((candidate) => candidate.id === relationId);
              return relation ? [relation.sourceTypeId, relation.targetTypeId] : [];
            })
          : [],
      ),
    ].filter((id) => id !== this.typeId);
  }
  applyCalculationDraft = (draft: { source: CalculationSource; expression: CalculationExpression }) => {
    this.chooseSource(draft.source);
    this.onChange("expression", draft.expression);
  };
  chooseSource = (source: ValueSource) => {
    const linked = linkedFlow(this.form.expression);
    const keeps =
      source === "formula" ||
      source === "input" ||
      (source === "rollup" && linked.hops.length > 0) ||
      (source === "lookup" &&
        linked.hops.length > 0 &&
        linked.hops.every((hop, index) =>
          relationshipChoices(linkedTypeIds(linked, this.typeId, this.model)[index], this.model, true).some(
            (choice) => choice.relation.id === hop.relationId && choice.direction === hop.direction,
          ),
        ));
    this.onChange("source", source);
    if (!keeps) this.onChange("expression", UNSET);
    else if (source === "lookup" || source === "rollup") {
      this.onChange(
        "expression",
        linkedExpression(
          withAggregate(
            linked,
            source === "lookup" ? "one" : aggregateOf(linked) === "one" ? "sum" : aggregateOf(linked),
          ),
        ),
      );
    }
  };
  protected override requiredFields() {
    return [{ id: "label" as const, message: this.t("RecordModel.nameRequired") }];
  }
  protected override validateDraft() {
    const issue = this.calculationIssues[0];
    const value = this.form.triggerValue;
    const changes = this.isCalculated && this.form.updates === "whenChanged";
    const missingLink = this.isCalculated && this.form.updates === "whenLinked" && !this.usesOwnLink;
    const missingTrigger = changes && !this.triggerField;
    const missingValue =
      changes && Boolean(this.triggerField) && (value === undefined || value === null || value === "");
    return [
      ...(issue ? [{ path: ["expression"], message: this.issueMessage(issue) }] : []),
      ...(missingTrigger ? [{ path: ["triggerFieldId"], message: this.triggerMessages.field }] : []),
      ...(missingValue ? [{ path: ["triggerValue"], message: this.triggerMessages.value }] : []),
      ...(missingLink ? [{ path: ["updates"], message: this.t("RecordModel.calculationFlow.missing.linked") }] : []),
      ...this.valueIssues(changes),
    ];
  }
  private valueIssues(changes: boolean) {
    const { choices, defaultValue, hasDefaultValue, triggerValue } = this.form;
    const typed = [
      ...(!this.isCalculated && hasDefaultValue
        ? [{ id: "defaultValue", raw: defaultValue, field: this.inputDefinition }]
        : []),
      ...(changes && this.triggerField ? [{ id: "triggerValue", raw: triggerValue, field: this.triggerField }] : []),
    ].flatMap(({ id, raw, field }) => {
      const value = recordInputValue(raw, field);
      const message = value && recordValueIssueMessage(this.rootStore, value, field);
      return message ? [{ path: [id], message }] : [];
    });
    const message = this.t("Common.errors.recordNumberInvalid");
    const cells = this.form.valueType === "select" ? wrongNumberCells(choices.columns, choices.options) : [];
    return [...typed, ...cells.map((path) => ({ path: ["choices", "options", ...path], message }))];
  }
  protected override formPath([, key, ...rest]: PropertyKey[]): PropertyKey[] {
    if (key === "options") return ["choices", "options", ...rest];
    if (key === "behavior") return rest.slice(0, 1);
    return key === "format" ? rest : [key];
  }
  issueMessage(issue: FlowIssue) {
    return issueText(issue, this.t, (operator) => this.t(`RecordModel.operators.${operator}`));
  }
  get triggerMessages() {
    return {
      field: this.t("RecordModel.calculationFlow.missing.trigger"),
      value: this.t("RecordModel.calculationFlow.missing.triggerValue"),
    };
  }
  stepType(path: ExpressionPath) {
    const step = expressionAt(this.form.expression, path);
    return step ? calculationResultType(step, this.typeId, this.model) : null;
  }
  get triggerFields() {
    return this.model.fields.filter(
      (field): field is RecordField =>
        field.typeId === this.typeId &&
        !field.archived &&
        !field.multiple &&
        !["channels", "file", "address"].includes(field.valueType) &&
        field.behavior.kind === "input",
    );
  }
  get draftBehavior(): RecordField["behavior"] | null {
    if (this.form.source === "input") return null;
    const trigger = this.triggerField;
    return calculationBehavior({
      source: this.form.source,
      expression: this.form.expression,
      updates: this.form.updates,
      allowManualOverride: this.form.allowManualOverride,
      triggerFieldId: this.form.triggerFieldId,
      triggerValue: trigger ? recordInputValue(this.form.triggerValue, trigger) : null,
    });
  }
  get usesOwnLink() {
    return expressionOwnLinks(this.form.expression).length > 0;
  }
  get triggerField() {
    return this.triggerFields.find((field) => field.id === this.form.triggerFieldId);
  }
  protected override afterChange(id?: string): void {
    const derivedCurrency = this.derivedType?.currency;
    if ((id === "expression" || id === "source") && !this.original && derivedCurrency)
      this.form.currency = derivedCurrency.toLowerCase();
    if (id === "valueType" && !["number", "currency"].includes(this.form.valueType)) this.form.decimalPlaces = "";
    if (id === "valueType" && this.form.valueType === "channels") {
      this.form.source = "input";
      this.form.required = false;
      this.form.multiple = false;
    }
    if (id === "valueType" || id === "multiple") {
      this.form.hasDefaultValue = false;
      this.form.defaultValue = undefined;
    }
    if (
      id === "hasDefaultValue" &&
      this.form.hasDefaultValue &&
      this.form.defaultValue === undefined &&
      this.form.valueType === "boolean"
    )
      this.form.defaultValue = false;
    if (id === "triggerFieldId")
      this.form.triggerValue = this.triggerField?.valueType === "boolean" ? false : undefined;
    this.publication = null;
    super.afterChange();
  }
  protected override enrichPreviewChange(
    change: ConfigurationChange,
    preview: ConfigurationPreview,
  ): ConfigurationChange {
    const operation = change.operations.find((operation) => operation.operation === "putField");
    if (
      !operation ||
      operation.operation !== "putField" ||
      operation.field.behavior.kind === "input" ||
      !this.canPublishSummary ||
      (!this.original?.publishedSummary && !this.form.publishedSummary)
    )
      return change;
    const calculation = preview.calculations.find((calculation) => calculation.fieldId === operation.field.id);
    if (!calculation) return change;
    const operations: ConfigurationChange["operations"] = [
      ...change.operations.filter(
        (candidate) => candidate.operation !== "publishSummary" || candidate.fieldId !== operation.field.id,
      ),
      {
        operation: "publishSummary",
        fieldId: operation.field.id,
        published: this.form.publishedSummary,
        dependencyHash: calculation.dependencyHash,
      },
    ];
    this.publication = { signature: JSON.stringify(toJS(this.form)), operations };
    return { ...change, operations };
  }
  operations(): ConfigurationChange["operations"] {
    if (this.canPublishSummary && this.publication?.signature === JSON.stringify(toJS(this.form)))
      return this.publication.operations;
    const form = this.form;
    const trigger = this.triggerField;
    const triggerValue = trigger ? recordInputValue(form.triggerValue, trigger) : null;
    const behavior: RecordField["behavior"] =
      form.source === "input"
        ? {
            kind: "input",
            ...(form.hasDefaultValue
              ? {
                  defaultValue: recordInputValue(form.defaultValue, this.inputDefinition),
                }
              : {}),
          }
        : calculationBehavior({
            source: form.source,
            expression: form.expression,
            updates: form.updates,
            allowManualOverride: form.allowManualOverride,
            triggerFieldId: form.triggerFieldId,
            triggerValue,
          });
    const derived = this.derivedType;
    const valueType = derived?.valueType ?? form.valueType;
    const currency = form.currency.toUpperCase();
    const field = {
      id: form.id ?? this.definitionId,
      typeId: this.typeId,
      label: form.label,
      valueType,
      behavior,
      required: form.required,
      multiple: !derived && MULTIPLE_VALUE_TYPES.includes(valueType) && form.multiple,
      position:
        this.original?.position ??
        Math.max(
          -1,
          ...this.model.fields.filter((field) => field.typeId === this.typeId).map((field) => field.position),
        ) + 1,
      format: {
        ...this.original?.format,
        currency: valueType === "currency" ? currency : null,
        decimalPlaces:
          ["number", "currency"].includes(valueType) && form.decimalPlaces.trim() !== ""
            ? Number(form.decimalPlaces)
            : null,
        onClick: CLICK_ACTION_VALUE_TYPES.includes(valueType) ? form.onClick : null,
        ...(valueType === "channels" ? { providerAvatar: form.providerAvatar } : {}),
      },
      options:
        derived?.valueType === "select"
          ? derived.options
          : valueType === "select"
            ? optionsWithAttributes(form.choices.columns, form.choices.options)
            : [],
    };
    return [{ operation: "putField", field }];
  }
}
