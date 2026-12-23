"use client";

import type { LucideIcon } from "lucide-react";
import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { ReactElement, ReactNode } from "react";

import { Inbox } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { PageState } from "@/components/page-state/page-state";

import type { DataViewAdd } from "./data-view-add";

type EmptyStateDescriptor = {
  title: string;
  body?: string;
  icon?: LucideIcon;
};

type SharedProps<E extends HasId> = {
  action?: ReactNode;
  store: BaseDataViewStore<E>;
  descriptor?: EmptyStateDescriptor;
} & DataViewAdd;

type Props<E extends HasId> = SharedProps<E> &
  (
    | {
        reason: "filtered";
        background?: never;
      }
    | { background: ReactElement; reason: "true-empty" }
  );

export const DataViewEmpty = observer(function DataViewEmpty<E extends HasId>({
  store,
  addLabel,
  onAdd,
  descriptor,
  reason,
  background,
  action,
}: Props<E>) {
  const t = useTranslations();

  const labels = store.recordLabels;
  const Icon = descriptor?.icon ?? Inbox;
  const singularLabel = labels?.singular ?? "";
  const pluralLabel = labels?.plural ?? "";

  if (reason === "filtered") {
    return (
      <PageState
        action={
          <Button size="sm" variant="secondary" onClick={() => store.setQueryOptions({ filters: [], searchTerm: "" })}>
            {t("Common.emptyState.clearFilters")}
          </Button>
        }
        description={
          labels
            ? t("Common.emptyState.filteredBody", { plural: pluralLabel })
            : t("Common.emptyState.genericFilteredBody")
        }
        icon={Icon}
        state="empty"
        title={t("Common.emptyState.filteredTitle")}
      />
    );
  }

  const title = !store.canCreate
    ? labels
      ? t("Common.emptyState.readOnlyTitle", { plural: pluralLabel })
      : (descriptor?.title ?? t("Common.emptyState.genericTitle"))
    : (descriptor?.title ??
      (labels ? t("Common.emptyState.title", { plural: pluralLabel }) : t("Common.emptyState.genericTitle")));
  const description = !store.canCreate
    ? labels
      ? t("Common.emptyState.readOnlyBody", { plural: pluralLabel })
      : descriptor?.body
    : (descriptor?.body ?? (labels ? t("Common.emptyState.body", { singular: singularLabel }) : undefined));

  return (
    <PageState
      action={
        action ??
        (onAdd && store.canCreate ? (
          <Button size="sm" variant="secondary" onClick={() => onAdd()}>
            {addLabel}
          </Button>
        ) : undefined)
      }
      background={background}
      description={description}
      icon={Icon}
      state="empty"
      title={title}
    />
  );
});
