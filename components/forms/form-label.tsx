"use client";

import type { ComponentProps } from "react";

import { observer } from "mobx-react-lite";

import { Label } from "@/components/ui/label";
import { cn } from "@/core/utils/cn";

import { useAppForm } from "./form-context";

type Props = ComponentProps<typeof Label> & {
  fieldId?: string;
  invalid?: boolean;
};

export const FormLabel = observer(({ className, htmlFor, fieldId, invalid, ...props }: Props) => {
  const store = useAppForm();
  const errorKey = fieldId ?? htmlFor;
  const hasError = invalid ?? Boolean(errorKey && store?.getError(errorKey)?.length);

  return (
    <Label
      className={cn("gap-0 text-xs font-normal text-muted-foreground", hasError && "text-destructive", className)}
      htmlFor={htmlFor}
      {...props}
    />
  );
});
