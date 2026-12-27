"use client";

import { IN_PLACE_EDITOR_CLASS } from "@/components/records/inline-edit-classes";
import { useInlineEditHint } from "@/components/records/use-inline-edit-hint";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import type {
  RecordFieldView,
  RecordRef,
  RecordRelationship,
  RecordScalar,
} from "@/features/records/record-model.schema";
import type { RecordLinkLabels, RecordRow } from "@/features/records/record-presentation";
import type { RecordColumn } from "@/features/records/record-columns";
import type { RecordChoice } from "@/features/records/get-record-choices.interactor";
import type { RecordsStore } from "./records.store";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown, Pencil } from "lucide-react";

import { AppChip } from "@/components/chip/app-chip";
import { EmptyValue } from "@/components/shared/empty-value";
import { Button } from "@/components/ui/button";
import { focusCalendarDay } from "@/components/ui/calendar";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FOCUS_EDGE_CLASS, FOCUS_OPENER_CLASS } from "@/components/ui/focus-line";
import { ResponsiveOverlay } from "@/components/modal/responsive-overlay";
import { focusOverlayContent } from "@/components/ui/overlay-focus-target";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AppForm, AppFormProvider } from "@/components/forms/form-context";
import { FormAutocompleteAvatar } from "@/components/forms/form-autocomplete-avatar";
import { FormFooterActions } from "@/components/forms/form-footer-actions";
import { SelectionOptionsSkeleton } from "@/components/forms/selection-loading";
import { useWorkspaceSlug, workspaceHref } from "@/i18n/navigation";
import { detectKeyboardPlatform, writesCharacter } from "@/components/keyboard/key-matching";
import { toChipColor } from "@/constants/chip-colors";
import { isInteractiveClick } from "@/components/data-view/is-interactive-click";
import { useDataViewItemLayout } from "@/components/data-view/data-view-item-layout";
import { recordDisplayName } from "@/features/records/record-display-name";
import { cn } from "@/core/utils/cn";
import { ITEM_REVEAL_CLASS } from "@/components/ui/item-actions";
import { CLICK_ACTION_VALUE_TYPES } from "@/features/records/record-model-validation";
import { runUserAction } from "@/core/errors/report-application-error";
import { actionData } from "@/core/utils/action-data";
import { getActiveUsersAction } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRecordValueFormat } from "@/components/records/record-value";
import { isRecordFieldWritable, recordDraftValue } from "@/features/records/record-input-value";
import type { SentenceValueFormat } from "@/features/records/calculation-sentence";
import type { SentenceModel } from "@/features/records/formula-references";

import { expressionResolves, expressionSegments, sentenceText } from "@/features/records/calculation-sentence";
import { InlineAssigneesStore } from "./inline-assignees.store";
import { RecordChangedValueDialog } from "./record-changed-value-dialog";
import { RecordFieldValueEditor, editsFlush } from "./record-field-value-editor";
import { RecordFieldValueStore } from "./record-field-value.store";
import { RecordInputField } from "./record-input-field";
import { useRecordChoices } from "@/components/records/use-record-choices";
import { isEmptyResult } from "./record-chip-row-model";

const EDIT_TARGET_SELECTOR = "[data-edit-target]";
const IN_PLACE_EDITOR_SELECTOR = "[data-in-place-editor]";
const EDIT_SURFACE_CLASS =
  "gap-2 rounded-md px-2 py-1 -mx-2 transition-colors hover:bg-foreground/5 focus-within:bg-foreground/5 data-[state=open]:bg-foreground/5";
const EDIT_TARGET_CLASS = cn(
  EDIT_SURFACE_CLASS,
  "inline-flex min-h-6 min-w-0 cursor-pointer items-center text-left disabled:cursor-default aria-disabled:cursor-default",
  FOCUS_EDGE_CLASS,
);
export const EDIT_SPACE_BUTTON_CLASS = "sr-only";
export const EDIT_SPACE_FOCUS_CLASS = cn("rounded-md", FOCUS_OPENER_CLASS);
const IN_PLACE_VALUE_TYPES: RecordFieldView["valueType"][] = ["text", "number", "currency", "url"];

const DATE_VALUE_TYPES: RecordFieldView["valueType"][] = ["date", "dateTime", "dateRange", "dateTimeRange"];

export function inlineEditorPopoverClass(field: Pick<RecordFieldView, "valueType" | "multiple">) {
  if (field.valueType === "richText") return "w-xl p-0";
  if (DATE_VALUE_TYPES.includes(field.valueType)) return "w-auto p-0";
  return editsFlush(field) ? "w-80 p-0" : undefined;
}

const LINK_VALUE_TYPES: readonly RecordFieldView["valueType"][] = [...CLICK_ACTION_VALUE_TYPES, "file"];

export function showsLinks(field: Pick<RecordFieldView, "valueType">) {
  return LINK_VALUE_TYPES.includes(field.valueType);
}

export function isClickBesideLinks(event: MouseEvent<HTMLElement>) {
  return event.currentTarget.contains(event.target as Node) && !isInteractiveClick(event);
}

export type RecordOpener = { href: string; onOpen: (trigger: HTMLElement) => void };

export const RecordOpenLink = observer(function RecordOpenLink({
  records,
  record,
  opener,
  children,
}: {
  records: RecordsStore;
  record: RecordRow;
  opener: RecordOpener;
  children: ReactNode;
}) {
  const workspace = useWorkspaceSlug();
  return (
    <a
      className="block w-fit max-w-full min-w-0 truncate rounded-sm text-inherit"
      data-slot="data-row-open"
      href={workspaceHref(opener.href, workspace)}
      {...selectionHandlers(records, record, (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) return;
        event.preventDefault();
        opener.onOpen(event.currentTarget);
      })}
    >
      {children}
    </a>
  );
});

export function focusFirstControl(event: Event) {
  if (!(event.currentTarget instanceof HTMLElement) || focusCalendarDay(event, { preventScroll: true })) return;
  const control = event.currentTarget.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([aria-hidden="true"]), textarea, [role="combobox"]',
  );
  if (control) control.focus({ preventScroll: true });
  else focusOverlayContent(event);
}

export function canEditInline(store: RecordsStore, record: RecordRow, field: RecordFieldView) {
  if (!store.canUpdateRecord(record) || !isRecordFieldWritable(field)) return false;
  const result = record.fields.find((value) => value.fieldId === field.id)?.result;
  return result?.state !== "restricted" && result?.state !== "error";
}

export function canEditAssignees(records: RecordsStore, record: RecordRow) {
  return records.canUpdateRecord(record) && !records.type?.embedded;
}

export function isCalculatedField(field: RecordFieldView) {
  return !isRecordFieldWritable(field) && field.valueType !== "channels";
}

export function hasInlineRelationshipEditor(records: RecordsStore, record: RecordRow, relation: RecordRelationship) {
  return (
    records.canUpdateRecord(record) &&
    !records.presentation.model.types.some((type) => type.embedded && type.parentRelationshipId === relation.id)
  );
}

function editsInPlace(field: RecordFieldView) {
  return !field.multiple && IN_PLACE_VALUE_TYPES.includes(field.valueType);
}

function selectionHandlers(
  records: RecordsStore,
  record: RecordRow,
  onClick?: (event: MouseEvent<HTMLElement>) => void,
) {
  const selecting = () => records.selectedIds.size > 0 && records.isItemSelectable(record);
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (selecting()) event.preventDefault();
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      if (selecting()) {
        event.preventDefault();
        records.toggleItemSelection(record.id);
        return;
      }
      onClick?.(event);
    },
  };
}

function fieldResult(record: RecordRow, field: RecordFieldView) {
  return record.fields.find((value) => value.fieldId === field.id)?.result;
}

function nextEditTarget(from: HTMLElement, backwards: boolean) {
  const scope = from.closest("[data-slot='table'], [data-slot='kanban-root']");
  const targets = scope?.querySelectorAll<HTMLElement>(
    `${EDIT_TARGET_SELECTOR}:not(:disabled), ${IN_PLACE_EDITOR_SELECTOR}`,
  );
  const direction = backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const candidates = [...(targets ?? [])].filter(
    (target) => !from.contains(target) && Boolean(from.compareDocumentPosition(target) & direction),
  );
  return backwards ? candidates.at(-1) : candidates[0];
}

function selectInput(editor: HTMLElement | null) {
  const input = editor?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type="hidden"]), textarea');
  input?.focus({ preventScroll: true });
  input?.select();
}

function startEditing(target: HTMLElement) {
  const tableCell = target.closest("td");
  if (target.hasAttribute("data-edit-in-place")) flushSync(() => target.click());
  else if (target.matches(IN_PLACE_EDITOR_SELECTOR)) selectInput(target);
  else target.focus({ preventScroll: true });
  (tableCell ?? document.activeElement)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function openOnLetter(records: RecordsStore, open: () => void, busy = false) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (!writesCharacter(event.nativeEvent, detectKeyboardPlatform(navigator))) return;
    if (records.selectedIds.size > 0) return;
    if (busy) {
      event.preventDefault();
      return;
    }
    flushSync(open);
    const menu = document.activeElement?.closest('[role="menu"]');
    menu?.dispatchEvent(new window.KeyboardEvent("keydown", { key: event.key, bubbles: true }));
  };
}

function movesInside(event: FocusEvent<HTMLElement>) {
  return event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
}

function EmptyValueTarget() {
  return (
    <span
      className={cn(
        ITEM_REVEAL_CLASS,
        "inline-flex items-center text-muted-foreground/60 group-focus-visible/edit:opacity-100 group-data-[state=open]/edit:opacity-100",
      )}
      data-empty-target=""
    >
      <EmptyValue />

      <Pencil aria-hidden className="size-3.5" />
    </span>
  );
}

function useInlineSave(records: RecordsStore, record: RecordRow, field: RecordFieldView) {
  const [busy, setBusy] = useState(false);
  const save = (value: RecordScalar | null) =>
    runUserAction(async () => {
      setBusy(true);
      try {
        const outcome = await records.updateRecordField(record, field.id, value);
        if (outcome.invalid?.length) toastZodErrorTree({ errors: outcome.invalid });
      } finally {
        setBusy(false);
      }
    });
  return { busy, save };
}

function useKeptRow(records: RecordsStore, record: RecordRow) {
  const release = useRef<() => void>(undefined);
  const releaseRow = useCallback(() => release.current?.(), []);
  const keepRow = useCallback(() => {
    releaseRow();
    release.current = records.keepRow(record.id);
  }, [records, record.id, releaseRow]);
  useEffect(() => {
    keepRow();
    return releaseRow;
  }, [keepRow, releaseRow]);
  return { keepRow, releaseRow };
}

function useFieldValueStore(records: RecordsStore, record: RecordRow, field: RecordFieldView, onDone: () => void) {
  const { keepRow, releaseRow } = useKeptRow(records, record);
  const lastChange = useRef(0);
  const [store] = useState(() => {
    const result = fieldResult(record, field);
    const created: RecordFieldValueStore = new RecordFieldValueStore(
      records.rootStore,
      field,
      recordDraftValue(result?.state === "value" ? result.value : null, field),
      (value) => {
        const change = (lastChange.current += 1);
        return records.updateRecordField(record, field.id, value, () => {
          if (change === lastChange.current && created.isLoading) releaseRow();
        });
      },
      onDone,
      () => records.rowChangedByOthers(record),
    );
    return created;
  });
  return { store, keepRow };
}

const InlineFieldForm = observer(function InlineFieldForm({
  records,
  record,
  field,
  onDone,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  onDone: () => void;
}) {
  const { store } = useFieldValueStore(records, record, field, onDone);
  return (
    <>
      <RecordFieldValueEditor
        saveOnDatePick
        files={record.files}
        label={null}
        members={record.memberUsers}
        store={store}
        onCancel={onDone}
      />

      <RecordChangedValueDialog store={store} />
    </>
  );
});

const InlineAssigneesForm = observer(function InlineAssigneesForm({
  records,
  record,
  onDone,
}: {
  records: RecordsStore;
  record: RecordRow;
  onDone: () => void;
}) {
  const t = useTranslations();
  const inputId = useId();
  useKeptRow(records, record);
  const [store] = useState(() => new InlineAssigneesStore(records, record, onDone));
  const [initialAssignedUsers] = useState(() => [...record.assignedUsers]);
  return (
    <AppForm store={store}>
      <FormAutocompleteAvatar
        inline
        ariaLabel={t("RecordModel.assignedTo")}
        getItems={(params) => actionData(getActiveUsersAction(params))}
        id="assignedUserIds"
        inputId={inputId}
        items={initialAssignedUsers}
        label={null}
        selectionMode="multiple"
      />

      <div className="flex items-center justify-end gap-2 border-t p-3">
        <FormFooterActions placement="overlay" store={store} onCancel={onDone} onSave={store.onSubmit} />
      </div>
    </AppForm>
  );
});

export const RecordInlineAssignees = observer(function RecordInlineAssignees({
  records,
  record,
  children,
  onOpenChange,
}: {
  records: RecordsStore;
  record: RecordRow;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations();
  const [open, setIsOpen] = useState(false);
  const setOpen = (value: boolean) => {
    setIsOpen(value);
    onOpenChange?.(value);
  };
  const label = t("RecordModel.assignedTo");
  return (
    <ResponsiveOverlay
      hideTitle
      open={open}
      popoverClassName="w-80"
      title={label}
      trigger={
        <button
          aria-label={t("RecordModel.editValue", { field: label })}
          className={EDIT_TARGET_CLASS}
          data-edit-target=""
          data-inline-edit="system:assignedTo"
          type="button"
          {...selectionHandlers(records, record)}
          onKeyDown={openOnLetter(records, () => setOpen(true))}
        >
          {record.assignedUserIds.length ? children : <EmptyValueTarget />}
        </button>
      }
      onOpenAutoFocus={focusFirstControl}
      onOpenChange={setOpen}
    >
      <div className="max-md:px-4 max-md:pb-3">
        {open && <InlineAssigneesForm record={record} records={records} onDone={() => setOpen(false)} />}
      </div>
    </ResponsiveOverlay>
  );
});

const InPlaceFieldInput = observer(function InPlaceFieldInput({
  records,
  record,
  field,
  onDone,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  onDone: (goingOn?: boolean) => void;
}) {
  const t = useTranslations();
  const inputId = useId();
  const container = useRef<HTMLDivElement>(null);
  const comesBack = useRef(false);
  const { store, keepRow } = useFieldValueStore(records, record, field, () => onDone());
  const multilineText = field.valueType === "text" && field.id !== records.type?.primaryFieldId;
  const showHint = useInlineEditHint(multilineText);
  useEffect(() => selectInput(container.current), []);
  const commit = (goingOn = false) => {
    if (store.hasUnsavedChanges) runUserAction(() => store.apply(false));
    else onDone(goingOn);
  };
  const comeBack = (event: Event) => {
    event.preventDefault();
    comesBack.current = true;
    container.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
    comesBack.current = false;
  };
  const editor = (
    <div
      ref={container}
      className={IN_PLACE_EDITOR_CLASS}
      data-in-place-editor={field.id}
      role="presentation"
      onBlur={(event) => {
        if (movesInside(event) || store.isLoading) return;
        commit(event.relatedTarget instanceof Node && !event.relatedTarget.contains(event.currentTarget));
      }}
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => {
        if (!store.isLoading || comesBack.current || movesInside(event)) return;
        store.reopen();
        keepRow();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (store.isLoading) return;
          store.resetForm();
          onDone();
        } else if (
          event.key === "Enter" &&
          !event.nativeEvent.isComposing &&
          !(event.shiftKey && event.target instanceof HTMLTextAreaElement && multilineText)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!store.isLoading) commit();
        } else if (event.key === "Tab") {
          event.preventDefault();
          const next = nextEditTarget(event.currentTarget, event.shiftKey);
          if (!store.isLoading) commit(Boolean(next));
          if (next && (store.isLoading || !store.hasUnsavedChanges)) startEditing(next);
        }
      }}
    >
      <AppFormProvider store={store}>
        <label className="sr-only" htmlFor={inputId}>
          {field.label}
        </label>

        <RecordInputField
          field={field}
          files={record.files}
          id="value"
          inputId={inputId}
          label={null}
          members={record.memberUsers}
          multilineText={multilineText || field.valueType === "url"}
        />

        {showHint && (
          <p aria-hidden className="mt-1 px-2 text-micro text-muted-foreground" data-inline-edit-hint="">
            {t("RecordModel.inlineEditHint")}
          </p>
        )}
      </AppFormProvider>
    </div>
  );
  return (
    <>
      {editor}

      <RecordChangedValueDialog store={store} onCloseAutoFocus={comeBack} />
    </>
  );
});

const InlineSelect = observer(function InlineSelect({
  records,
  record,
  field,
  children,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  children: ReactNode;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const { busy, save } = useInlineSave(records, record, field);
  const result = fieldResult(record, field);
  const current = result?.state === "value" && result.value.kind === "select" ? result.value.value : null;
  return (
    <DropdownMenu open={open} onOpenChange={(next) => setOpen(next && !busy)}>
      <DropdownMenuTrigger asChild>
        <button
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          aria-label={t("RecordModel.editValue", { field: field.label })}
          className={EDIT_TARGET_CLASS}
          data-edit-target=""
          data-inline-edit={field.id}
          type="button"
          {...selectionHandlers(records, record)}
          onKeyDown={openOnLetter(records, () => setOpen(true), busy)}
        >
          {current === null ? <EmptyValueTarget /> : children}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        className="flex max-h-[min(var(--radix-dropdown-menu-content-available-height),70dvh)] flex-col overflow-y-hidden"
      >
        <DropdownMenuGroup className="min-h-0 overflow-y-auto overscroll-contain">
          {field.options.map((option) => (
            <DropdownMenuItem
              key={option.id}
              aria-checked={option.id === current}
              data-selected={option.id === current || undefined}
              role="menuitemradio"
              onSelect={() => {
                if (option.id !== current) save({ kind: "select", value: option.id });
              }}
            >
              <AppChip variant={toChipColor(option.color)}>{option.label}</AppChip>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>

        {!field.required && current !== null && (
          <>
            <DropdownMenuSeparator />

            <DropdownMenuItem onSelect={() => save(null)}>{t("Common.actions.clear")}</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

const InlineBoolean = observer(function InlineBoolean({
  records,
  record,
  field,
  children,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  children?: ReactNode;
}) {
  const t = useTranslations();
  const layout = useDataViewItemLayout();
  const { busy, save } = useInlineSave(records, record, field);
  const result = fieldResult(record, field);
  const checked = result?.state === "value" && result.value.kind === "boolean" && result.value.value;
  const control = (
    <Switch
      aria-label={t("RecordModel.editValue", { field: field.label })}
      checked={checked}
      data-edit-target=""
      data-inline-edit={field.id}
      pending={busy}
      size="sm"
      {...selectionHandlers(records, record)}
      onCheckedChange={(next) => save({ kind: "boolean", value: next })}
    />
  );
  if (layout !== "card" || !children) return control;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {children}

      {control}
    </span>
  );
});

const InPlaceField = observer(function InPlaceField({
  records,
  record,
  field,
  opener,
  children,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  opener?: RecordOpener;
  children: ReactNode;
}) {
  const t = useTranslations();
  const layout = useDataViewItemLayout();
  const [editing, setEditing] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const restoreFocus = useRef(false);
  const empty = isEmptyResult(fieldResult(record, field));
  const contact = field.valueType === "url";
  const label = t("RecordModel.editValue", { field: field.label });
  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    anchor.current?.querySelector<HTMLElement>(EDIT_TARGET_SELECTOR)?.focus({ preventScroll: true });
  }, [editing]);
  if (editing) {
    return (
      <span ref={anchor} className={cn("flex min-w-0", opener ? "w-full" : "max-w-xs")}>
        <InPlaceFieldInput
          field={field}
          record={record}
          records={records}
          onDone={(goingOn) => {
            const focus = document.activeElement;
            const isHere = Boolean(focus && anchor.current?.contains(focus));
            const isInQuestion = Boolean(focus?.closest('[data-slot="confirm-dialog"]'));
            restoreFocus.current = !goingOn && (focus === document.body || isHere || isInQuestion);
            setEditing(false);
          }}
        />
      </span>
    );
  }
  if (opener && !empty) {
    return (
      <span
        ref={anchor}
        className={cn("flex min-h-6 min-w-0 items-center gap-2", EDIT_SPACE_FOCUS_CLASS)}
        data-edit-surface=""
      >
        {layout === "row" ? (
          <RecordOpenLink opener={opener} record={record} records={records}>
            {children}
          </RecordOpenLink>
        ) : (
          <span className="min-w-0 truncate">{children}</span>
        )}

        <button
          data-opener
          aria-label={label}
          className={EDIT_SPACE_BUTTON_CLASS}
          data-edit-in-place=""
          data-edit-target=""
          data-inline-edit={field.id}
          type="button"
          {...selectionHandlers(records, record, () => setEditing(true))}
        >
          {t("RecordModel.edit")}
        </button>
      </span>
    );
  }
  if (contact && !empty) {
    return (
      <span
        ref={anchor}
        className={cn(
          "flex min-h-6 min-w-0 items-center",
          EDIT_SPACE_FOCUS_CLASS,
          layout === "row" && cn(EDIT_SURFACE_CLASS, "cursor-text"),
        )}
        data-edit-surface=""
        data-inline-edit-space={layout === "row" ? field.id : undefined}
        role="presentation"
        onClick={(event: MouseEvent<HTMLSpanElement>) => {
          if (layout !== "row" || records.selectedIds.size > 0 || isInteractiveClick(event)) return;
          event.stopPropagation();
          setEditing(true);
        }}
      >
        <span className="-m-1 min-w-0 truncate p-1">{children}</span>

        <button
          data-opener
          aria-label={label}
          className={EDIT_SPACE_BUTTON_CLASS}
          data-edit-in-place=""
          data-edit-target=""
          data-inline-edit={field.id}
          type="button"
          {...selectionHandlers(records, record, () => setEditing(true))}
        >
          {t("RecordModel.edit")}
        </button>
      </span>
    );
  }
  return (
    <span ref={anchor} className="flex max-w-full min-w-0">
      <button
        aria-label={label}
        className={EDIT_TARGET_CLASS}
        data-edit-in-place=""
        data-edit-target=""
        data-inline-edit={field.id}
        type="button"
        {...selectionHandlers(records, record, () => setEditing(true))}
      >
        {empty ? <EmptyValueTarget /> : <span className="min-w-0 truncate">{children}</span>}
      </button>
    </span>
  );
});

const PopoverField = observer(function PopoverField({
  records,
  record,
  field,
  children,
  onOpenChange,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations();
  const layout = useDataViewItemLayout();
  const [open, setIsOpen] = useState(false);
  const setOpen = (value: boolean) => {
    setIsOpen(value);
    onOpenChange?.(value);
  };
  const empty = isEmptyResult(fieldResult(record, field));
  const holdsLinks = showsLinks(field) && !empty;
  const files = field.valueType === "file";
  const opensOnClick = files || layout === "row";
  const label = t("RecordModel.editValue", { field: field.label });
  const trigger = (
    <button
      aria-label={label}
      className={
        holdsLinks ? EDIT_SPACE_BUTTON_CLASS : cn(EDIT_TARGET_CLASS, field.valueType === "richText" && "max-w-full")
      }
      data-edit-target=""
      data-inline-edit={field.id}
      data-opener={holdsLinks || undefined}
      type="button"
      {...selectionHandlers(records, record)}
      onKeyDown={openOnLetter(records, () => setOpen(true))}
    >
      {holdsLinks ? (
        t("RecordModel.edit")
      ) : empty ? (
        <EmptyValueTarget />
      ) : (
        <span className="min-w-0 truncate">{children}</span>
      )}
    </button>
  );
  return (
    <ResponsiveOverlay
      hideTitle
      anchor={
        holdsLinks
          ? (editTrigger) => (
              <span
                className={cn(
                  "flex min-h-6 min-w-0 items-center",
                  EDIT_SPACE_FOCUS_CLASS,
                  opensOnClick &&
                    cn(EDIT_SURFACE_CLASS, files ? "inline-flex cursor-pointer text-left" : "cursor-text"),
                )}
                data-edit-surface=""
                data-inline-edit-space={opensOnClick ? field.id : undefined}
                data-state={files && open ? "open" : undefined}
                role="presentation"
                onClick={(event: MouseEvent<HTMLSpanElement>) => {
                  if (!opensOnClick || records.selectedIds.size > 0 || !isClickBesideLinks(event)) return;
                  event.stopPropagation();
                  setOpen(true);
                }}
              >
                <span className={cn("min-w-0 truncate", !files && "-m-1 p-1")}>{children}</span>

                {editTrigger}
              </span>
            )
          : undefined
      }
      open={open}
      popoverClassName={inlineEditorPopoverClass(field) ?? "w-80"}
      title={field.label}
      trigger={trigger}
      onOpenAutoFocus={focusFirstControl}
      onOpenChange={setOpen}
    >
      <div className={cn("max-md:px-4 max-md:pb-3", !editsFlush(field) && "md:p-3")}>
        {open && <InlineFieldForm field={field} record={record} records={records} onDone={() => setOpen(false)} />}
      </div>
    </ResponsiveOverlay>
  );
});

export const RecordInlineField = observer(function RecordInlineField({
  records,
  record,
  field,
  opener,
  children,
  onOpenChange,
}: {
  records: RecordsStore;
  record: RecordRow;
  field: RecordFieldView;
  opener?: RecordOpener;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  if (field.valueType === "select" && !field.multiple) {
    return (
      <InlineSelect field={field} record={record} records={records}>
        {children}
      </InlineSelect>
    );
  }
  if (field.valueType === "boolean") {
    return (
      <InlineBoolean field={field} record={record} records={records}>
        {children}
      </InlineBoolean>
    );
  }
  if (editsInPlace(field)) {
    return (
      <InPlaceField field={field} opener={opener} record={record} records={records}>
        {children}
      </InPlaceField>
    );
  }
  return (
    <PopoverField field={field} record={record} records={records} onOpenChange={onOpenChange}>
      {children}
    </PopoverField>
  );
});

export function calculatedFieldLabel(
  field: RecordFieldView,
  model: SentenceModel,
  t: ReturnType<typeof useTranslations>,
  format: SentenceValueFormat,
) {
  const expression = field.behavior.kind === "input" ? undefined : field.behavior.expression;
  return expression && expressionResolves(expression, model)
    ? t("RecordModel.calculatedValue", {
        formula: sentenceText(
          expressionSegments(expression, field.typeId, {
            model,
            t: (key: string, values?: Record<string, string>) => t(key, values),
            format,
            operatorLabel: (operator) => t(`RecordModel.operators.${operator}`),
          }),
        ),
      })
    : t("RecordModel.calculatedValuePlain");
}

export function CalculatedFieldText({ field, model }: { field: RecordFieldView; model: SentenceModel }) {
  const t = useTranslations();
  const valueFormat = useRecordValueFormat();
  return calculatedFieldLabel(field, model, t, valueFormat);
}

export function RecordCalculatedValue({
  field,
  model,
  children,
}: {
  field: RecordFieldView;
  model: SentenceModel;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex min-w-0 max-w-full truncate"
          data-calculated-field={field.id}
          data-slot="calculated-value"
        >
          {children}
        </span>
      </TooltipTrigger>

      <TooltipContent>
        <CalculatedFieldText field={field} model={model} />
      </TooltipContent>
    </Tooltip>
  );
}

export const RecordLinkPicker = observer(function RecordLinkPicker({
  typeId,
  label,
  linkLabels,
  linked,
  failed,
  busy = false,
  onRetry,
  onToggle,
  onOpenRecord,
  children,
}: {
  typeId: string;
  label: string;
  linkLabels: RecordLinkLabels;
  linked: RecordChoice[] | null;
  failed: boolean;
  busy?: boolean;
  onRetry: () => void;
  onToggle: (choice: RecordChoice, isLinked: boolean) => void;
  onOpenRecord: (ref: RecordRef) => void;
  children?: ReactNode;
}) {
  const t = useTranslations();
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const debounced = useDebouncedValue(search);
  const options = useRecordChoices({ typeId, page: 1, pageSize: 25, search: debounced }, true, attempt);
  const linkedIds = new Set((linked ?? []).map((entry) => entry.ref.recordId));
  return (
    <Command shouldFilter={false}>
      <CommandInput aria-label={label} value={search} onValueChange={setSearch} />

      <CommandList>
        {options.loading || search !== debounced || linked === null ? (
          <SelectionOptionsSkeleton label={t("Loading.text")} />
        ) : options.failed || failed ? (
          <div className="flex items-center gap-2 p-3 text-sm" role="alert">
            <span>{t("Common.notifications.unexpectedError")}</span>

            <Button
              size="sm"
              type="button"
              variant="secondary"
              onClick={() => {
                setAttempt((value) => value + 1);
                onRetry();
              }}
            >
              {t("ErrorCard.retry")}
            </Button>
          </div>
        ) : (
          <>
            <CommandEmpty>{t("Common.inputs.emptyContent")}</CommandEmpty>

            <CommandGroup>
              {(options.data?.records ?? []).map((choice) => {
                const isLinked = linkedIds.has(choice.ref.recordId);
                return (
                  <CommandItem
                    key={choice.ref.recordId}
                    aria-selected={isLinked}
                    disabled={busy}
                    value={choice.ref.recordId}
                    onSelect={() => onToggle(choice, isLinked)}
                  >
                    <span className="flex-1 truncate">
                      {recordDisplayName(choice.title, linkLabels[choice.ref.typeId], t)}
                    </span>

                    {isLinked && <Check aria-hidden className="size-4" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>

            {linked.length > 0 && (
              <CommandGroup className="border-t border-border" data-slot="open-linked-records">
                {linked.map((choice) => (
                  <CommandItem
                    key={`open:${choice.ref.recordId}`}
                    value={`open:${choice.ref.recordId}`}
                    onSelect={() => onOpenRecord(choice.ref)}
                  >
                    <span className="flex-1 truncate">
                      {t("RecordModel.openRecord", {
                        name: recordDisplayName(choice.title, linkLabels[choice.ref.typeId], t),
                      })}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {children}
          </>
        )}
      </CommandList>
    </Command>
  );
});

const InlineRelationshipPicker = observer(function InlineRelationshipPicker({
  records,
  record,
  relation,
  direction,
  label,
  onDone,
  onOpenRecord,
}: {
  records: RecordsStore;
  record: RecordRow;
  relation: RecordRelationship;
  direction: "outgoing" | "incoming";
  label: string;
  onDone: () => void;
  onOpenRecord: (ref: RecordRef) => void;
}) {
  useKeptRow(records, record);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const typeId = direction === "outgoing" ? relation.targetTypeId : relation.sourceTypeId;
  const singular = (direction === "outgoing" ? relation.sourceCardinality : relation.targetCardinality) === "one";
  const linked = useRecordChoices(
    {
      typeId,
      page: 1,
      pageSize: 100,
      linkedTo: { ref: record.ref, relationId: relation.id, direction },
    },
    true,
    attempt,
  );
  const linkedRecords = linked.data?.records ?? [];
  const toggle = (choice: RecordChoice, isLinked: boolean) =>
    runUserAction(async () => {
      if (busy) return;
      const changes = isLinked
        ? [
            {
              action: "unlink" as const,
              relationId: relation.id,
              direction,
              record: choice.ref,
            },
          ]
        : [
            ...(singular
              ? linkedRecords.map((entry) => ({
                  action: "unlink" as const,
                  relationId: relation.id,
                  direction,
                  record: entry.ref,
                }))
              : []),
            {
              action: "link" as const,
              relationId: relation.id,
              direction,
              record: choice.ref,
            },
          ];
      setBusy(true);
      try {
        const outcome = await records.updateRecordLinks(record, changes);
        if (outcome.saved) onDone();
        else if (outcome.invalid?.length) toastZodErrorTree({ errors: outcome.invalid });
      } finally {
        setBusy(false);
      }
    });
  return (
    <RecordLinkPicker
      busy={busy}
      failed={linked.failed}
      label={label}
      linkLabels={records.presentation.linkLabels}
      linked={linked.loading ? null : linkedRecords}
      typeId={typeId}
      onOpenRecord={(ref) => {
        onDone();
        onOpenRecord(ref);
      }}
      onRetry={() => setAttempt((value) => value + 1)}
      onToggle={toggle}
    />
  );
});

export const RecordInlineRelationship = observer(function RecordInlineRelationship({
  records,
  record,
  relation,
  direction,
  label,
  empty,
  onOpenRecord,
  children,
}: {
  records: RecordsStore;
  record: RecordRow;
  relation: RecordRelationship;
  direction: "outgoing" | "incoming";
  label: string;
  empty: boolean;
  onOpenRecord: (ref: RecordRef) => void;
  children: ReactNode;
}) {
  const t = useTranslations();
  const layout = useDataViewItemLayout();
  const [open, setOpen] = useState(false);
  const trigger = (
    <PopoverTrigger asChild>
      <button
        aria-label={t("RecordModel.editValue", { field: label })}
        className={empty ? EDIT_TARGET_CLASS : EDIT_SPACE_BUTTON_CLASS}
        data-edit-target=""
        data-inline-edit={relation.id}
        data-opener={!empty || undefined}
        type="button"
        {...selectionHandlers(records, record)}
        onKeyDown={openOnLetter(records, () => setOpen(true))}
      >
        {empty ? <EmptyValueTarget /> : t("RecordModel.edit")}
      </button>
    </PopoverTrigger>
  );
  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      {empty ? (
        trigger
      ) : (
        <PopoverAnchor asChild>
          <span
            className={cn(
              "flex min-h-6 min-w-0 items-center",
              EDIT_SPACE_FOCUS_CLASS,
              layout === "row" && cn(EDIT_SURFACE_CLASS, "flex-1 cursor-pointer"),
            )}
            data-edit-surface=""
            data-inline-edit-space={layout === "row" ? relation.id : undefined}
            role="presentation"
            onClick={(event: MouseEvent<HTMLSpanElement>) => {
              if (layout !== "row" || records.selectedIds.size > 0 || isInteractiveClick(event)) return;
              event.stopPropagation();
              setOpen(true);
            }}
          >
            <span className="min-w-0 flex-1">{children}</span>

            {layout === "row" && (
              <ChevronsUpDown
                aria-hidden
                className={cn(ITEM_REVEAL_CLASS, "ml-auto size-3.5 shrink-0 text-muted-foreground")}
              />
            )}

            {trigger}
          </span>
        </PopoverAnchor>
      )}

      <PopoverContent align="start" aria-label={label} className="w-72 p-0" onOpenAutoFocus={focusFirstControl}>
        {open && (
          <InlineRelationshipPicker
            direction={direction}
            label={label}
            record={record}
            records={records}
            relation={relation}
            onDone={() => setOpen(false)}
            onOpenRecord={onOpenRecord}
          />
        )}
      </PopoverContent>
    </Popover>
  );
});

export const RecordPropertyEditor = observer(function RecordPropertyEditor({
  records,
  record,
  column,
  onDone,
  onOpenRecord,
}: {
  records: RecordsStore;
  record: RecordRow;
  column: RecordColumn<RecordFieldView>;
  onDone: () => void;
  onOpenRecord: (ref: RecordRef) => void;
}) {
  if (column.id === "system:assignedTo")
    return <InlineAssigneesForm record={record} records={records} onDone={onDone} />;

  if (column.kind === "relationship") {
    return (
      <InlineRelationshipPicker
        direction={column.direction}
        label={column.label}
        record={record}
        records={records}
        relation={column.relation}
        onDone={onDone}
        onOpenRecord={onOpenRecord}
      />
    );
  }
  if (column.kind !== "field") return null;
  return (
    <>
      <p className={cn("text-xs font-medium text-muted-foreground", editsFlush(column.field) && "px-3 pt-3")}>
        {column.label}
      </p>

      <InlineFieldForm field={column.field} record={record} records={records} onDone={onDone} />
    </>
  );
});
