"use client";

import type { ComponentProps } from "react";

import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";

import { Input } from "@/components/ui/input";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

type Props = Omit<ComponentProps<typeof Input>, "inputMode" | "onBlur" | "onChange" | "onFocus" | "type" | "value"> & {
  value: string;
  onValueChange: (value: string) => void;
};

export const DecimalInput = observer(function DecimalInput({ value, onValueChange, readOnly, ...props }: Props) {
  const intlStore = useHydratedIntlStore();
  const formatted = intlStore.formatDecimalForEditing(value);
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(formatted);

  useEffect(() => {
    if (!focused) setText(formatted);
  }, [formatted, focused]);

  return (
    <Input
      {...props}
      inputMode="decimal"
      readOnly={readOnly}
      type="text"
      value={text}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        const next = event.target.value.trim();
        setText(event.target.value);
        onValueChange(intlStore.parseNumberToCanonical(next) ?? next);
      }}
      onFocus={() => {
        if (!readOnly) setFocused(true);
      }}
    />
  );
});
