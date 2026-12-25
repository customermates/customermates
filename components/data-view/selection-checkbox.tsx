"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Checkbox } from "@/components/ui/checkbox";

export const SelectAllCheckbox = observer(function SelectAllCheckbox<E extends HasId>({
  store,
}: {
  store: BaseDataViewStore<E>;
}) {
  const t = useTranslations();
  const selectable = store.items.filter((item) => store.isItemSelectable(item));
  const allSelected = selectable.length > 0 && selectable.every((item) => store.selectedIds.has(item.id));
  const someSelected = !allSelected && selectable.some((item) => store.selectedIds.has(item.id));
  return (
    <Checkbox
      aria-label={t("DataView.selectAllRows")}
      checked={allSelected ? true : someSelected ? "indeterminate" : false}
      onCheckedChange={(checked) => store.setPageSelection(checked === true)}
    />
  );
});

export const SelectRowCheckbox = observer(function SelectRowCheckbox<E extends HasId>({
  className,
  item,
  position,
  store,
}: {
  className?: string;
  item: E;
  position: number;
  store: BaseDataViewStore<E>;
}) {
  const t = useTranslations();
  if (!store.isItemSelectable(item)) return null;
  const name = store.itemName(item);
  return (
    <Checkbox
      aria-label={name ? t("DataView.selectNamed", { name }) : t("DataView.selectRow", { id: position })}
      checked={store.selectedIds.has(item.id)}
      className={className}
      onCheckedChange={() => store.toggleItemSelection(item.id)}
      onClick={(event) => event.stopPropagation()}
    />
  );
});
