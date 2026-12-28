"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { useAppForm } from "@/components/forms/form-context";
import { IsoDateRangePicker } from "@/components/ui/iso-date-range-picker";
import { fromLocalIso } from "@/components/ui/iso-date-values";
import { cn } from "@/core/utils/cn";

import { filterButtonStateClass } from "./filter-input-state";

type Props = {
  id: string;
  isValidFilter: boolean;
  granularity?: "day" | "minute";
};

export const FilterInputIsoDateRange = observer(({ id, isValidFilter, granularity = "day" }: Props) => {
  const store = useAppForm();
  const t = useTranslations();
  const raw = store?.getValue(id);
  const tuple = Array.isArray(raw) ? (raw as Array<string | undefined>) : undefined;
  const dateOnly = granularity === "day";

  return (
    <IsoDateRangePicker
      timesNeedRange
      className={cn("size-full", filterButtonStateClass(isValidFilter))}
      dateOnly={dateOnly}
      disabled={store?.isDisabled}
      from={fromLocalIso(tuple?.[0], dateOnly)}
      id={id}
      panelLabel={t("Common.inputs.dateRangePlaceholder")}
      to={fromLocalIso(tuple?.[1], dateOnly)}
      onChange={(value) => {
        store?.onChange(id, value);
        store?.flushPendingChanges?.();
      }}
    />
  );
});
