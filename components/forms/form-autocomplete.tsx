"use client";

import type { ReactElement, ReactNode } from "react";
import type { GetResult } from "@/core/base/base-get.interactor";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { CheckIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { AppChip } from "@/components/chip/app-chip";
import { useNavigateToHref } from "@/components/shared/use-navigate-to-href";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { FormLabel } from "./form-label";
import { FormControlRow } from "./form-control-row";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useChoiceFieldLock, useFormFieldErrors, useResolvedFieldLabel } from "./use-form-field";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { SelectionOptionsSkeleton, SelectionValueSkeleton } from "./selection-loading";
import { runUserAction } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";

type Identifiable = { id: string } | { key: string } | { value: string };

type OptionElement = ReactElement<{ textValue?: string; children?: ReactNode }>;

type Props<T extends Identifiable> = {
  id: string;
  inputId?: string;
  label?: string | null;
  ariaLabel?: string;
  errorId?: string;
  labelEndAddon?: ReactNode;
  controlStartAddon?: ReactNode;
  placeholder?: string;
  required?: boolean;
  selectionMode?: "single" | "multiple";
  value?: string | string[];
  items?: Iterable<T>;
  getItems?: (params: { searchTerm?: string }) => Promise<GetResult<T>>;
  filterFunction?: (item: T) => boolean;
  children: (item: T) => OptionElement;
  renderValue: (items: Array<{ key: string; data?: T }>) => ReactNode;
  onCreate?: (name: string) => Promise<{ ok: true; data: T } | { ok: false; error: unknown }>;
  onChipClick?: (key: string) => void;
  emptyContent?: ReactNode;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  containerClassName?: string;
  popoverFitContent?: boolean;
  chipHref?: (key: string) => string | undefined;
  onSelectionDataChange?: (items: Array<{ key: string; data?: T }>) => void;
  onValueChange?: (value: string | string[] | undefined) => void;
  onOpenChange?: (open: boolean) => void;
  inline?: boolean;
};

function keyOf<T extends Identifiable>(item: T): string {
  if ("key" in item) return item.key;
  if ("value" in item) return item.value;
  return item.id;
}

function textOf(rendered: OptionElement): string {
  const textFromProp = rendered?.props?.textValue;
  if (textFromProp) return textFromProp;
  const children = rendered?.props?.children;
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  return "";
}

export const FormAutocomplete = observer(
  <T extends Identifiable>({
    id,
    inputId,
    label,
    ariaLabel,
    errorId,
    labelEndAddon,
    controlStartAddon,
    placeholder,
    required,
    selectionMode = "single",
    value: controlledValue,
    items,
    getItems,
    filterFunction,
    children,
    renderValue,
    onCreate,
    onChipClick,
    emptyContent,
    disabled,
    readOnly,
    className,
    containerClassName,
    popoverFitContent = false,
    chipHref,
    onSelectionDataChange,
    onValueChange,
    onOpenChange,
    inline = false,
  }: Props<T>) => {
    const store = useAppForm();
    const navigateToHref = useNavigateToHref();
    const t = useTranslations();
    const resolvedPlaceholder = placeholder ?? t("Common.ariaLabels.selectOption");
    const resolvedEmptyContent = emptyContent ?? t("Common.inputs.emptyContent");
    const resolvedLabel = useResolvedFieldLabel(id, label);
    const [open, setOpen] = useState(false);
    const [holdsFocus, setHoldsFocus] = useState(false);
    const [input, setInput] = useState("");
    const [optionResult, setOptionResult] = useState<{
      key: string;
      resolver: Props<T>["getItems"];
      status: "success" | "error";
      items: T[];
    } | null>(null);
    const [optionAttempt, setOptionAttempt] = useState(0);
    const [isCreating, setIsCreating] = useState(false);
    const [selectedData, setSelectedData] = useState<Map<string, T>>(new Map());
    const searchInputRef = useRef<HTMLInputElement>(null);
    const debouncedInput = useDebouncedValue(input);

    const raw = controlledValue ?? (store?.getValue(id) as string | string[] | undefined);
    const selectedKeys = (raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]).filter(Boolean);

    const { hasError: hasOwnError, message } = useFormFieldErrors(id);
    const hasError = hasOwnError || Boolean(errorId);
    const { isDisabled, isSaving, isReadOnly, canEdit } = useChoiceFieldLock({ disabled, readOnly });
    const isPlainText = isReadOnly && !holdsFocus;
    const domId = inputId ?? id;
    const labelId = `${domId}-label`;
    const describedBy = errorId ?? fieldDescribedBy(domId, message);

    const itemsArray: T[] = useMemo(() => Array.from(items ?? []), [items]);
    const popoverOpen = canEdit && (open || inline);
    const optionRequestKey = popoverOpen && getItems ? JSON.stringify([debouncedInput, optionAttempt]) : null;
    const isOptionsLoading =
      optionRequestKey !== null &&
      (input !== debouncedInput || optionResult?.key !== optionRequestKey || optionResult.resolver !== getItems);
    const matchingOptionResult =
      optionResult?.key === optionRequestKey && optionResult.resolver === getItems ? optionResult : null;
    const optionError = matchingOptionResult?.status === "error";
    const fetchedItems = matchingOptionResult?.items ?? [];

    useEffect(() => {
      if (!getItems || optionRequestKey === null) return;
      let active = true;

      const [searchTerm] = JSON.parse(optionRequestKey) as [string, number];
      void getItems({ searchTerm: searchTerm || undefined })
        .then((res) => {
          if (active) {
            setOptionResult({
              key: optionRequestKey,
              resolver: getItems,
              status: "success",
              items: res.items || [],
            });
          }
        })
        .catch((error: unknown) => {
          if (notifyIfWorkspaceChanged(error)) return;
          if (active) {
            setOptionResult((previous) => ({
              key: optionRequestKey,
              resolver: getItems,
              status: "error",
              items: previous?.resolver === getItems ? previous.items : [],
            }));
          }
        });

      return () => {
        active = false;
      };
    }, [getItems, optionRequestKey]);

    const allItems = useMemo(() => {
      const byKey = new Map<string, T>();
      for (const it of itemsArray) byKey.set(keyOf(it), it);
      for (const it of fetchedItems) if (!byKey.has(keyOf(it))) byKey.set(keyOf(it), it);
      for (const k of selectedKeys) {
        if (!byKey.has(k)) {
          const d = selectedData.get(k);
          if (d) byKey.set(k, d);
        }
      }
      return Array.from(byKey.values());
    }, [itemsArray, fetchedItems, selectedKeys, selectedData]);

    const filteredItems = useMemo(() => {
      const q = input.trim().toLowerCase();
      return allItems
        .filter((it) => (filterFunction ? filterFunction(it) : true))
        .filter((it) => {
          if (!q) return true;
          return textOf(children(it)).toLowerCase().includes(q);
        });
    }, [allItems, filterFunction, input, children]);

    const selectedItems = useMemo(() => {
      const index = new Map(allItems.map((item) => [keyOf(item), item]));
      const entries = selectedKeys.map((key) => ({
        key,
        data: index.get(key),
      }));
      return selectionMode === "multiple" ? entries : entries.slice(0, 1);
    }, [allItems, selectedKeys, selectionMode]);
    const selectedItemsRef = useRef(selectedItems);
    selectedItemsRef.current = selectedItems;
    const selectedItemKeys = selectedItems.map((item) => item.key).join("|");

    useEffect(() => {
      onSelectionDataChange?.(selectedItemsRef.current);
    }, [onSelectionDataChange, selectedItemKeys]);

    function commit(next: string[] | string | undefined) {
      if (!canEdit) return;
      if (onValueChange) onValueChange(next);
      else if (store) store.onChange(id, next);
      setInput("");
    }

    function changeOpen(next: boolean) {
      if (!canEdit) return;
      setOpen(next);
      onOpenChange?.(next);
    }

    function toggleKey(nextKey: string) {
      const all = [...itemsArray, ...fetchedItems];
      const found = all.find((it) => keyOf(it) === nextKey);
      if (found) setSelectedData((prev) => new Map(prev).set(nextKey, found));

      if (selectionMode === "multiple") {
        const exists = selectedKeys.includes(nextKey);
        commit(exists ? selectedKeys.filter((k) => k !== nextKey) : [...selectedKeys, nextKey]);
      } else {
        commit(nextKey);
        changeOpen(false);
      }
    }

    function handleRemove(k: string) {
      if (selectionMode === "multiple") commit(selectedKeys.filter((x) => x !== k));
      else commit(undefined);
    }

    async function handleCreate() {
      if (!onCreate || isCreating || isOptionsLoading || optionError) return;
      const name = input.trim();
      if (!name) return;
      setIsCreating(true);
      try {
        const res = await onCreate(name);
        if (!res.ok) {
          toastZodErrorTree(res.error);
          return;
        }

        const created = res.data;
        const k = keyOf(created);
        setOptionResult((prev) => ({
          key: prev?.key ?? input,
          resolver: getItems,
          status: "success",
          items: [...(prev?.items ?? []), created],
        }));
        setSelectedData((prev) => new Map(prev).set(k, created));
        toggleKey(k);
      } finally {
        setIsCreating(false);
      }
    }

    const renderedSelection = useMemo(() => {
      if (selectedItems.length === 0) return null;
      const rendered = renderValue(selectedItems);
      const isMulti = selectionMode === "multiple";
      const renderedItems = Array.isArray(rendered) ? rendered : [rendered];
      return selectedItems.map((entry, index) => {
        const el = entry.data ? (
          renderedItems[index]
        ) : (
          <AppChip data-selection-state={isOptionsLoading ? "loading" : "unavailable"}>
            {isOptionsLoading ? <SelectionValueSkeleton /> : t("Common.inputs.unavailableSelection")}
          </AppChip>
        );
        if (!React.isValidElement(el)) return el;

        const itemKey = entry.key;

        const withClose =
          isMulti && canEdit
            ? React.cloneElement(el as React.ReactElement<{ endContent?: React.ReactNode }>, {
                endContent: (
                  <span
                    data-remove-selection
                    aria-label={t("Common.actions.remove")}
                    className="inline-flex size-4 items-center justify-center rounded-sm text-muted-foreground transition-[color,transform] hover:bg-accent hover:text-accent-foreground cursor-pointer active:scale-[0.97] motion-reduce:transition-none"
                    role="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleRemove(itemKey);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemove(itemKey);
                      }
                    }}
                  >
                    <XIcon className="size-3" />
                  </span>
                ),
              })
            : el;

        const href = chipHref?.(itemKey);

        if (isDisabled || isSaving || (!onChipClick && !href)) {
          return (
            <span key={itemKey} className="inline-flex min-w-0 max-w-full">
              {withClose}
            </span>
          );
        }

        if (href) {
          return (
            <a
              key={itemKey}
              className={cn("relative inline-flex min-w-0 max-w-full cursor-pointer rounded-md", FOCUS_EDGE_CLASS)}
              href={href}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("[data-remove-selection]")) {
                  e.preventDefault();
                  return;
                }
                e.stopPropagation();
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
                e.preventDefault();
                if (onChipClick) onChipClick(itemKey);
                else navigateToHref(href);
              }}
            >
              {withClose}
            </a>
          );
        }

        return (
          <span
            key={itemKey}
            className={cn("relative inline-flex min-w-0 max-w-full cursor-pointer rounded-md", FOCUS_EDGE_CLASS)}
            role="button"
            tabIndex={0}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("[data-remove-selection]")) return;
              e.stopPropagation();
              onChipClick?.(itemKey);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onChipClick?.(itemKey);
              }
            }}
          >
            {withClose}
          </span>
        );
      });
    }, [selectedItems, selectionMode, renderValue, onChipClick, canEdit, isDisabled, isSaving, isOptionsLoading, t]);

    const fieldClassName = cn(
      "w-full justify-between font-normal h-auto min-h-9 px-3 py-1.5",
      !selectedKeys.length && "text-muted-foreground",
      hasError && "border-destructive",
      className,
    );
    const selectionContent = (
      <span className="flex flex-wrap items-center gap-1 text-left flex-1 min-w-0">
        {selectedKeys.length ? renderedSelection : resolvedPlaceholder}
      </span>
    );
    const hasReadOnlyChipActions = isReadOnly && selectedKeys.length > 0 && (Boolean(onChipClick) || Boolean(chipHref));

    const showCreate =
      Boolean(onCreate) &&
      Boolean(input.trim()) &&
      filteredItems.length === 0 &&
      !isOptionsLoading &&
      !isCreating &&
      !optionError &&
      canEdit;

    const commandPanel = (
      <Command shouldFilter={false}>
        <CommandInput
          ref={searchInputRef}
          autoFocus
          aria-describedby={inline ? describedBy : undefined}
          aria-invalid={(inline && hasError) || undefined}
          placeholder={t("Common.table.search")}
          readOnly={isCreating}
          value={input}
          onKeyDown={(e) => {
            if (e.key === "Enter" && showCreate) {
              e.preventDefault();
              runUserAction(handleCreate);
            }
          }}
          onValueChange={setInput}
        />

        <CommandList aria-busy={isOptionsLoading || isCreating || undefined}>
          {(isOptionsLoading || isCreating) && <SelectionOptionsSkeleton label={t("Loading.text")} />}

          {!isOptionsLoading && !isCreating && optionError && (
            <div className="flex flex-col items-center gap-2 px-3 py-4 text-center text-sm" role="alert">
              <span className="text-muted-foreground">{t("Common.notifications.unexpectedError")}</span>

              <Button
                size="sm"
                type="button"
                variant="secondary"
                onClick={() => setOptionAttempt((value) => value + 1)}
              >
                {t("ErrorCard.retry")}
              </Button>
            </div>
          )}

          {!isOptionsLoading && !isCreating && !optionError && filteredItems.length === 0 && !showCreate && (
            <CommandEmpty>{resolvedEmptyContent}</CommandEmpty>
          )}

          {showCreate && (
            <CommandGroup>
              <CommandItem value={`__create__${input}`} onSelect={() => runUserAction(handleCreate)}>
                {t("Common.inputs.addOption", { value: input.trim() })}
              </CommandItem>
            </CommandGroup>
          )}

          {!isOptionsLoading && !optionError && filteredItems.length > 0 && (
            <CommandGroup>
              {filteredItems.map((item) => {
                const k = keyOf(item);
                const rendered = children(item);
                const selected = selectedKeys.includes(k);
                return (
                  <CommandItem
                    key={k}
                    className={cn(selected && "bg-accent")}
                    data-selected={selected}
                    value={k}
                    onSelect={() => {
                      toggleKey(k);
                      if (inline && selectionMode === "multiple")
                        searchInputRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    {rendered}

                    {inline && selected && <CheckIcon aria-hidden className="ml-auto size-4" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    );

    if (inline) {
      return (
        <div data-inline-autocomplete="">
          {commandPanel}

          <FormFieldNotes inset domId={domId} error={message} />
        </div>
      );
    }

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        {resolvedLabel && (
          <div className="flex items-center gap-1.5">
            <FormLabel fieldId={id} htmlFor={isPlainText ? undefined : domId} id={labelId}>
              {resolvedLabel}

              {required ? <span className="text-destructive"> *</span> : null}
            </FormLabel>

            {labelEndAddon}
          </div>
        )}

        <FormControlRow startAddon={controlStartAddon}>
          {isPlainText ? (
            <Button asChild className={fieldClassName} variant="field">
              <div
                aria-busy={isOptionsLoading || undefined}
                aria-describedby={describedBy}
                aria-label={resolvedLabel ? undefined : (ariaLabel ?? resolvedPlaceholder)}
                aria-labelledby={resolvedLabel ? labelId : undefined}
                data-field-state="read-only"
                data-invalid={hasError || undefined}
                id={domId}
                role="group"
                tabIndex={hasReadOnlyChipActions ? undefined : 0}
              >
                {selectionContent}
              </div>
            </Button>
          ) : (
            <Popover modal open={popoverOpen} onOpenChange={canEdit ? changeOpen : undefined}>
              <PopoverTrigger asChild>
                <Button
                  aria-busy={isOptionsLoading || undefined}
                  aria-describedby={describedBy}
                  aria-disabled={isSaving || isReadOnly || undefined}
                  aria-expanded={popoverOpen}
                  aria-invalid={hasError}
                  aria-label={resolvedLabel ? undefined : (ariaLabel ?? resolvedPlaceholder)}
                  aria-readonly={isSaving || isReadOnly || undefined}
                  className={fieldClassName}
                  disabled={isDisabled}
                  id={domId}
                  role="combobox"
                  type="button"
                  variant="field"
                  onBlur={() => setHoldsFocus(false)}
                  onFocus={() => setHoldsFocus(true)}
                >
                  {selectionContent}

                  <ChevronsUpDownIcon className="ml-2 size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>

              <PopoverContent
                align="start"
                className={cn(
                  "p-0",
                  popoverFitContent
                    ? "min-w-(--radix-popover-trigger-width) max-w-(--radix-popover-content-available-width) w-max"
                    : "w-(--radix-popover-trigger-width)",
                )}
                onOpenAutoFocus={() => searchInputRef.current?.focus()}
              >
                {commandPanel}
              </PopoverContent>
            </Popover>
          )}
        </FormControlRow>

        <FormFieldNotes domId={domId} error={message} />
      </div>
    );
  },
);
