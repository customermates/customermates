"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { useAppForm } from "@/components/forms/form-context";
import { IsoDatePicker } from "@/components/ui/iso-date-picker";
import { fromLocalIso } from "@/components/ui/iso-date-values";
import { cn } from "@/core/utils/cn";

import { filterButtonStateClass } from "./filter-input-state";

type Props = {
  id: string;
  isValidFilter: boolean;
  granularity?: "day" | "minute";
};

export const FilterInputIsoDate = observer(({ id, isValidFilter, granularity = "day" }: Props) => {
  const store = useAppForm();
  const t = useTranslations();
  const raw = store?.getValue(id);
  const dateOnly = granularity === "day";

  return (
    <IsoDatePicker
      className={cn("size-full", filterButtonStateClass(isValidFilter))}
      dateOnly={dateOnly}
      disabled={store?.isDisabled}
      id={id}
      panelLabel={t("Common.inputs.datePlaceholder")}
      selected={fromLocalIso(typeof raw === "string" ? raw : undefined, dateOnly)}
      timeLabel={t("Common.datePresets.startTime")}
      onChange={(value) => {
        store?.onChange(id, value);
        store?.flushPendingChanges?.();
      }}
    />
  );
});
