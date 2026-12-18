"use client";

import type { FilterPaletteSearch, FilterTarget } from "./filter-target";
import type { ComponentProps, ReactNode } from "react";

import { useEffect, useRef } from "react";
import { Filter } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useFilterPalette } from "./use-filter-palette";

import { TopBarIndicatorButton } from "@/components/shared/top-bar-action-buttons";
import { Button } from "@/components/ui/button";
import { FilterPalette } from "@/components/data-view/filter-palette/filter-palette";
import { MAX_APPLIED_FILTERS } from "@/components/data-view/filter-palette/filter-palette.store";
import { ResponsiveOverlay } from "@/components/modal/responsive-overlay";
import { runUserAction } from "@/core/errors/report-application-error";
import { useFilterFieldLabel } from "@/components/data-view/use-filter-field-label";

type Props = {
  store: FilterTarget;
  search?: FilterPaletteSearch;
  registerOpener?: (open: () => void) => () => void;
  headerAction?: (close: () => void) => ReactNode;
  footerAction?: ReactNode;
  notice?: ReactNode | ((close: () => void) => ReactNode);
  onCloseAutoFocus?: ComponentProps<typeof ResponsiveOverlay>["onCloseAutoFocus"];
  compact?: boolean;
  id?: string;
};

export const FilterTargetPopover = observer(function FilterTargetPopover({
  store,
  search,
  registerOpener,
  compact,
  id,
  headerAction,
  footerAction,
  notice,
  onCloseAutoFocus,
}: Props) {
  const t = useTranslations();
  const palette = useFilterPalette(store);

  const visible =
    store.filterableFields.length > 0 ||
    Boolean(store.filters?.length) ||
    Boolean(store.groups?.length) ||
    Boolean(search);
  const openable = visible && !store.isDisabled;
  useEffect(
    () => (openable ? registerOpener?.(() => palette.openFor(store)) : undefined),
    [registerOpener, palette, store, openable],
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const filterFieldLabel = useFilterFieldLabel();

  if (!visible) return null;

  const activeFilterCount = (store.filters?.length ?? 0) + (store.groups?.length ?? 0) + (search?.term ? 1 : 0);
  const isOpen = palette.isOpen && palette.target === store;
  const page = palette.page;
  const title =
    isOpen && page.kind !== "root"
      ? filterFieldLabel(page.field, palette.activeTarget?.filterColumns)
      : (palette.activeGroup?.label ?? t("Common.filters.palette.title"));

  function commitFocusedInput() {
    contentRef.current?.querySelector<HTMLElement>(":focus")?.blur();
  }

  function handleClose() {
    commitFocusedInput();
    palette.close();
  }

  function handleOpenChange(open: boolean) {
    if (open) palette.openFor(store);
    else handleClose();
  }

  function handleEscapeKeyDown(event: KeyboardEvent) {
    if (palette.pages.length === 1) return;

    event.preventDefault();
    commitFocusedInput();
    palette.pop();
  }

  function handleClear() {
    search?.apply(undefined);
    runUserAction(() => palette.clearFilters());
  }

  const trigger = (
    <TopBarIndicatorButton
      active={activeFilterCount > 0}
      compact={compact}
      disabled={store.isDisabled}
      icon={Filter}
      id={id}
      label={t("Common.ariaLabels.tooltipFilters")}
      type="button"
    />
  );

  const footer = (
    <div className="flex w-full flex-col gap-2">
      <div className="flex items-center justify-end gap-2">
        {palette.isAtFilterLimit && (
          <p aria-live="polite" className="mr-auto text-xs text-muted-foreground" role="status">
            {t("Common.filters.palette.limitReached", {
              count: palette.activeTarget?.maxFilters ?? MAX_APPLIED_FILTERS,
            })}
          </p>
        )}

        <Button
          className="h-8"
          disabled={
            palette.isDisabled ||
            (palette.appliedFilters.length === 0 && !palette.activeTarget?.groups?.length && !search?.term)
          }
          size="sm"
          type="button"
          variant="secondary"
          onClick={handleClear}
        >
          {t("Common.actions.clear")}
        </Button>

        {footerAction}
      </div>

      {page.kind === "root" && (typeof notice === "function" ? notice(handleClose) : notice)}
    </div>
  );

  const overlay = (
    <ResponsiveOverlay
      align="end"
      footer={footer}
      headerAction={headerAction?.(handleClose)}
      open={isOpen}
      popoverClassName="w-[min(22rem,var(--radix-popover-content-available-width))]"
      title={title}
      trigger={trigger}
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={handleEscapeKeyDown}
      onOpenChange={handleOpenChange}
    >
      <div ref={contentRef}>
        <FilterPalette palette={palette} search={search} store={store} />
      </div>
    </ResponsiveOverlay>
  );

  return overlay;
});
