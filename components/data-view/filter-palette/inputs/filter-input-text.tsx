"use client";

import { observer } from "mobx-react-lite";

import { useAppForm } from "@/components/forms/form-context";
import { Input } from "@/components/ui/input";
import { cn } from "@/core/utils/cn";

import { filterInputStateClass } from "./filter-input-state";

type Props = {
  id: string;
  isValidFilter: boolean;
};

export const FilterInputText = observer(({ id, isValidFilter }: Props) => {
  const store = useAppForm();
  const value = (store?.getValue(id) as string | number | undefined) ?? "";

  return (
    <Input
      className={cn("h-full", filterInputStateClass(isValidFilter))}
      disabled={store?.isDisabled}
      id={id}
      value={value}
      onBlur={() => store?.flushPendingChanges?.()}
      onChange={(event) => store?.onChange(id, event.target.value)}
    />
  );
});
