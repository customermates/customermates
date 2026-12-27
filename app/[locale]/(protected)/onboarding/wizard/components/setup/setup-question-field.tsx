"use client";

import type { SetupAnswerValue } from "@/features/workspace-setup/setup-answers.schema";
import type { SetupQuestionDescriptor } from "./setup-question-descriptor";

import type { DragEndEvent } from "@dnd-kit/core";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormAutocompleteCountry } from "@/components/forms/form-autocomplete-country";
import { FormAutocompleteCurrency } from "@/components/forms/form-autocomplete-currency";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { FormLabel } from "@/components/forms/form-label";
import { useSavingLock } from "@/components/forms/use-saving-lock";
import { DragHandle } from "@/components/shared/drag-handle";
import { useSortableAnnouncements } from "@/components/shared/use-sortable-announcements";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { getCurrencyLabel } from "@/constants/currencies";
import { cn } from "@/core/utils/cn";
import { SETUP_CUSTOM_TEXT_MAX } from "@/features/workspace-setup/setup-answers.schema";
import { APP_LOCALES } from "@/i18n/locale-registry";

import {
  SETUP_CHIP_CLASS,
  SetupCheckChip,
  SetupChoiceGroup,
  SetupCustomEntry,
  SetupRadioChip,
} from "./setup-choice-chips";
import { multipleChoiceAnswer } from "./setup-interview-state";
import { setupOptionIcon } from "./setup-option-icons";

const SEGMENT_MAX_OPTIONS = 3;
const SEGMENT_MAX_LABEL = 32;

function showsAsSegments(options: ReadonlyArray<{ label: string }>): boolean {
  return (
    options.length >= 2 &&
    options.length <= SEGMENT_MAX_OPTIONS &&
    options.every((option) => option.label.length <= SEGMENT_MAX_LABEL)
  );
}

function optionIcon(questionId: string, optionId: string) {
  const Icon = setupOptionIcon(questionId, optionId);
  return Icon ? <Icon aria-hidden /> : undefined;
}

type FieldProps<F extends SetupQuestionDescriptor["format"]> = {
  descriptor: Extract<SetupQuestionDescriptor, { format: F }>;
  value: Extract<SetupAnswerValue, { format: F }> | null;
  onChange: (value: Extract<SetupAnswerValue, { format: F }>) => void;
  disabled?: boolean;
  errorId?: string;
};

function SingleChoiceField({ descriptor, value, onChange, disabled, errorId }: FieldProps<"singleChoice">) {
  const t = useTranslations();
  const select = (id: string) => onChange({ format: "singleChoice", value: id });

  if (descriptor.optionSource === "countries") {
    return (
      <FormAutocompleteCountry
        ariaLabel={descriptor.label}
        disabled={disabled}
        errorId={errorId}
        id={`setup-${descriptor.id}`}
        label={null}
        value={value?.value.toLowerCase()}
        onValueChange={(next) => {
          if (typeof next === "string" && next) select(next.toUpperCase());
        }}
      />
    );
  }

  if (descriptor.optionSource === "currencies") {
    return (
      <FormAutocompleteCurrency
        ariaLabel={descriptor.label}
        disabled={disabled}
        errorId={errorId}
        id={`setup-${descriptor.id}`}
        label={null}
        value={value?.value.toLowerCase()}
        onValueChange={(next) => {
          if (typeof next === "string" && next) select(next.toUpperCase());
        }}
      />
    );
  }

  const options =
    descriptor.optionSource === "locales"
      ? APP_LOCALES.map((locale) => ({ id: locale, label: t(`Common.locales.${locale}`) }))
      : descriptor.options;

  const segments = descriptor.optionSource === null && showsAsSegments(options);

  return (
    <SetupChoiceGroup
      disabled={disabled}
      label={descriptor.label}
      segments={segments}
      value={value?.value ?? null}
      onValueChange={select}
    >
      {options.map((option) => (
        <SetupRadioChip
          key={option.id}
          checked={value?.value === option.id}
          errorId={errorId}
          icon={optionIcon(descriptor.id, option.id)}
          segment={segments}
          value={option.id}
        >
          {option.label}
        </SetupRadioChip>
      ))}
    </SetupChoiceGroup>
  );
}

function MultipleChoiceField({ descriptor, value, onChange, disabled, errorId }: FieldProps<"multipleChoice">) {
  const values = value?.values ?? [];
  const custom = value?.custom ?? [];
  const answer = multipleChoiceAnswer(values, custom, onChange);

  return (
    <div aria-label={descriptor.label} className="flex flex-wrap items-center gap-2" role="group">
      {descriptor.options.map((option) => (
        <SetupCheckChip
          key={option.id}
          checked={values.includes(option.id)}
          disabled={disabled}
          errorId={errorId}
          icon={optionIcon(descriptor.id, option.id)}
          onCheckedChange={(checked) => answer.toggle(option.id, checked)}
        >
          {option.label}
        </SetupCheckChip>
      ))}

      {custom.map((entry) => (
        <SetupCheckChip
          key={entry}
          checked
          disabled={disabled}
          onCheckedChange={(checked) => {
            if (!checked) answer.removeCustom(entry);
          }}
        >
          {entry}
        </SetupCheckChip>
      ))}

      {descriptor.allowCustom && answer.canAddCustom ? (
        <SetupCustomEntry disabled={disabled} onAdd={answer.addCustom} />
      ) : null}
    </div>
  );
}

const nextOrderedRowKey = () => crypto.randomUUID();

type OrderedItem = Extract<SetupAnswerValue, { format: "orderedList" }>["items"][number];

function OrderedListRow({
  rowKey,
  item,
  index,
  disabled,
  errorId,
  onChange,
  onRemove,
}: {
  rowKey: string;
  item: OrderedItem;
  index: number;
  disabled?: boolean;
  errorId?: string;
  onChange: (item: OrderedItem) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const savingLock = useSavingLock(Boolean(disabled));
  const sortable = useSortable({ id: rowKey, disabled });
  const name = item.label.trim() || t("WorkspaceSetup.interview.entryLabel", { index: index + 1 });
  return (
    <li
      ref={sortable.setNodeRef}
      className={cn(
        "col-span-full grid grid-cols-subgrid items-center rounded-md",
        sortable.isDragging && "relative z-10 bg-card shadow-md",
      )}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
    >
      <Input
        {...savingLock}
        aria-describedby={errorId}
        aria-invalid={errorId ? true : undefined}
        aria-label={t("WorkspaceSetup.interview.entryLabel", { index: index + 1 })}
        maxLength={SETUP_CUSTOM_TEXT_MAX}
        value={item.label}
        onChange={(event) => onChange({ ...item, label: event.target.value })}
      />

      <IconButton fieldAction disabled={disabled} icon={X} label={t("Common.actions.remove")} onClick={onRemove} />

      <DragHandle
        attributes={sortable.attributes}
        className={cn(disabled && "invisible")}
        label={t("DataView.dragToReorderNamed", { name })}
        listeners={sortable.listeners}
        setActivatorNodeRef={sortable.setActivatorNodeRef}
      />
    </li>
  );
}

function OrderedListField({ descriptor, value, onChange, disabled, errorId }: FieldProps<"orderedList">) {
  const t = useTranslations();
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const items = value?.items ?? [];
  const [rowKeys, setRowKeys] = useState<string[]>(() => items.map(nextOrderedRowKey));
  const keys =
    rowKeys.length === items.length ? rowKeys : items.map((_, index) => rowKeys[index] ?? nextOrderedRowKey());
  if (keys !== rowKeys) setRowKeys(keys);
  const accessibility = useSortableAnnouncements((id) => {
    const index = keys.indexOf(id);
    return items[index]?.label.trim() || t("WorkspaceSetup.interview.entryLabel", { index: index + 1 });
  });
  const update = (next: OrderedItem[], nextKeys: string[]) => {
    setRowKeys(nextKeys);
    onChange({ format: "orderedList", items: next });
  };
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (disabled || !over || active.id === over.id) return;
    const from = keys.indexOf(String(active.id));
    const to = keys.indexOf(String(over.id));
    if (from === -1 || to === -1) return;
    update(arrayMove(items, from, to), arrayMove(keys, from, to));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2">
        <DndContext
          accessibility={accessibility}
          collisionDetection={closestCenter}
          id={dndId}
          sensors={sensors}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={keys} strategy={verticalListSortingStrategy}>
            <ol aria-label={descriptor.label} className="col-span-full grid grid-cols-subgrid gap-y-2">
              {items.map((item, index) => (
                <OrderedListRow
                  key={keys[index]}
                  disabled={disabled}
                  errorId={item.label.trim() ? undefined : errorId}
                  index={index}
                  item={item}
                  rowKey={keys[index]}
                  onChange={(next) =>
                    update(
                      items.map((entry, at) => (at === index ? next : entry)),
                      keys,
                    )
                  }
                  onRemove={() =>
                    update(
                      items.filter((_, at) => at !== index),
                      keys.filter((_, at) => at !== index),
                    )
                  }
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      </div>

      <div>
        <Button
          disabled={disabled || items.length >= descriptor.maxItems}
          size="sm"
          type="button"
          variant="secondary"
          onClick={() => update([...items, { label: "" }], [...keys, nextOrderedRowKey()])}
        >
          <Plus aria-hidden />

          {t("WorkspaceSetup.interview.addEntry")}
        </Button>
      </div>
    </div>
  );
}

function RankedPickField({ descriptor, value, onChange, disabled, errorId }: FieldProps<"rankedPick">) {
  const t = useTranslations();
  const picks = value?.values ?? [];
  const full = picks.length >= descriptor.maxPicks;

  return (
    <div className="flex flex-col gap-2">
      <div aria-label={descriptor.label} className="flex flex-wrap gap-2" role="group">
        {descriptor.options.map((option) => {
          const rank = picks.indexOf(option.id);
          const picked = rank !== -1;
          return (
            <Toggle
              key={option.id}
              aria-describedby={picked ? undefined : errorId}
              aria-invalid={errorId && !picked ? true : undefined}
              aria-label={
                picked ? t("WorkspaceSetup.interview.rankedOption", { rank: rank + 1, label: option.label }) : undefined
              }
              className={SETUP_CHIP_CLASS}
              disabled={disabled || (full && !picked)}
              pressed={picked}
              size="sm"
              variant="outline"
              onPressedChange={(pressed) => {
                const next = pressed ? [...picks, option.id] : picks.filter((id) => id !== option.id);
                onChange({ format: "rankedPick", values: next });
              }}
            >
              {picked ? (
                <span
                  aria-hidden
                  className="grid size-4 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground tabular-nums"
                >
                  {rank + 1}
                </span>
              ) : null}

              {option.label}
            </Toggle>
          );
        })}
      </div>

      <p aria-live="polite" className="text-xs text-muted-foreground">
        {t("WorkspaceSetup.interview.rankedHint", { count: picks.length, max: descriptor.maxPicks })}
      </p>
    </div>
  );
}

function numberText(value: number | null | undefined) {
  return value === null || value === undefined ? "" : String(value);
}

function RangeField({
  descriptor,
  value,
  onChange,
  disabled,
  errorId,
  currency,
}: FieldProps<"range"> & { currency: string | null }) {
  const t = useTranslations();
  const locale = useLocale();
  const savingLock = useSavingLock(Boolean(disabled));
  const [minText, setMinText] = useState(numberText(value?.min));
  const [maxText, setMaxText] = useState(numberText(value?.max));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    if (value && Number(minText) !== value.min) setMinText(numberText(value.min));
    if (value && (maxText === "" ? null : Number(maxText)) !== value.max) setMaxText(numberText(value.max));
  }
  const clamp = (raw: number) => Math.min(descriptor.max, Math.max(descriptor.min, raw));
  const parse = (text: string) => (text.trim() === "" || Number.isNaN(Number(text)) ? null : Number(text));
  const change = (nextMin: string, nextMax: string) => {
    const min = parse(nextMin);
    if (min !== null) onChange({ format: "range", min, max: descriptor.single ? null : parse(nextMax) });
  };
  const settle = () => {
    if (disabled) return;
    const rawMin = parse(minText);
    if (rawMin === null) {
      setMinText(numberText(value?.min));
      return;
    }
    const min = clamp(rawMin);
    const rawMax = descriptor.single ? null : parse(maxText);
    const max = rawMax === null ? null : Math.max(min, clamp(rawMax));
    if (min !== value?.min || max !== value?.max) onChange({ format: "range", min, max });
    setMinText(numberText(min));
    setMaxText(numberText(max));
  };
  const unit =
    descriptor.unit === "currency"
      ? currency
        ? getCurrencyLabel(currency, locale)
        : ""
      : t("WorkspaceSetup.interview.days");
  const boundClassName = descriptor.single ? "w-32" : "min-w-0 flex-1 sm:w-32 sm:flex-none";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className={cn("flex items-center gap-2", !descriptor.single && "min-w-48 flex-1 sm:flex-none")}>
        <Input
          {...savingLock}
          aria-describedby={errorId}
          aria-invalid={errorId ? true : undefined}
          aria-label={descriptor.single ? descriptor.label : t("WorkspaceSetup.interview.rangeFrom")}
          className={boundClassName}
          inputMode="decimal"
          max={descriptor.max}
          min={descriptor.min}
          type="number"
          value={minText}
          onBlur={settle}
          onChange={(event) => {
            setMinText(event.target.value);
            change(event.target.value, maxText);
          }}
        />

        {descriptor.single ? null : (
          <>
            <span aria-hidden className="text-muted-foreground">
              –
            </span>

            <Input
              {...savingLock}
              aria-describedby={errorId}
              aria-invalid={errorId ? true : undefined}
              aria-label={t("WorkspaceSetup.interview.rangeTo")}
              className={boundClassName}
              inputMode="decimal"
              max={descriptor.max}
              min={descriptor.min}
              type="number"
              value={maxText}
              onBlur={settle}
              onChange={(event) => {
                setMaxText(event.target.value);
                change(minText, event.target.value);
              }}
            />
          </>
        )}
      </div>

      {unit ? <span className="text-sm text-muted-foreground">{unit}</span> : null}
    </div>
  );
}

function ShortTextField({ descriptor, value, onChange, disabled, errorId }: FieldProps<"shortText">) {
  const t = useTranslations();
  const savingLock = useSavingLock(Boolean(disabled));
  const props = {
    ...savingLock,
    "aria-describedby": errorId,
    "aria-invalid": errorId ? true : undefined,
    "aria-label": descriptor.label,
    maxLength: descriptor.maxLength,
    placeholder:
      descriptor.placeholder ?? (descriptor.optional ? t("WorkspaceSetup.interview.optionalPlaceholder") : undefined),
    value: value?.value ?? "",
  };
  return descriptor.maxLength > 200 ? (
    <Textarea {...props} rows={3} onChange={(event) => onChange({ format: "shortText", value: event.target.value })} />
  ) : (
    <Input {...props} onChange={(event) => onChange({ format: "shortText", value: event.target.value })} />
  );
}

type Props = {
  descriptor: SetupQuestionDescriptor;
  value: SetupAnswerValue | null;
  onChange: (value: SetupAnswerValue) => void;
  disabled?: boolean;
  hideLabel?: boolean;
  currency?: string | null;
  invalid?: boolean;
};

type BodyProps = Omit<Props, "hideLabel" | "invalid"> & { errorId?: string };

function FieldBody({ descriptor, value, onChange, disabled, currency, errorId }: BodyProps) {
  switch (descriptor.format) {
    case "singleChoice":
      return (
        <SingleChoiceField
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "singleChoice" ? value : null}
          onChange={onChange}
        />
      );
    case "multipleChoice":
      return (
        <MultipleChoiceField
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "multipleChoice" ? value : null}
          onChange={onChange}
        />
      );
    case "orderedList":
      return (
        <OrderedListField
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "orderedList" ? value : null}
          onChange={onChange}
        />
      );
    case "rankedPick":
      return (
        <RankedPickField
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "rankedPick" ? value : null}
          onChange={onChange}
        />
      );
    case "range":
      return (
        <RangeField
          currency={currency ?? null}
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "range" ? value : null}
          onChange={onChange}
        />
      );
    case "shortText":
      return (
        <ShortTextField
          descriptor={descriptor}
          disabled={disabled}
          errorId={errorId}
          value={value?.format === "shortText" ? value : null}
          onChange={onChange}
        />
      );
  }
}

export function SetupQuestionField({ descriptor, hideLabel = false, invalid, ...props }: Props) {
  const t = useTranslations();
  const labelId = `setup-question-${descriptor.id}`;
  const error = invalid ? t("Common.errors.mustNotBeBlank") : undefined;
  return (
    <div
      aria-label={hideLabel ? descriptor.label : undefined}
      aria-labelledby={hideLabel ? undefined : labelId}
      className="flex flex-col gap-1.5"
      data-invalid={invalid || undefined}
      role="group"
    >
      {hideLabel ? null : (
        <FormLabel className={cn(invalid && "text-destructive")} id={labelId}>
          {descriptor.label}

          {descriptor.optional ? null : <span className="text-destructive"> *</span>}
        </FormLabel>
      )}

      <FieldBody descriptor={descriptor} errorId={fieldDescribedBy(labelId, error)} {...props} />

      <FormFieldNotes domId={labelId} error={error} />
    </div>
  );
}
