"use client";

import { observer } from "mobx-react-lite";

import { FormattedTextField } from "@/components/editor/formatted-text-field";

import { fieldDescribedBy } from "./field-ids";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { FormLabel } from "./form-label";
import { useFormFieldErrors, useResolvedFieldLabel } from "./use-form-field";

type Props = {
  id: string;
  inputId?: string;
  label?: string | null;
  ariaLabel?: string;
  required?: boolean;
  flush?: boolean;
};

export const FormFormattedText = observer(function FormFormattedText({
  id,
  inputId,
  label,
  ariaLabel,
  required,
  flush = false,
}: Props) {
  const store = useAppForm();
  const resolvedLabel = useResolvedFieldLabel(id, label);
  const { hasError, message } = useFormFieldErrors(id);
  const domId = inputId ?? id;

  return (
    <div className="space-y-1.5">
      {resolvedLabel && (
        <FormLabel fieldId={id}>
          {resolvedLabel}

          {required ? <span className="text-destructive"> *</span> : null}
        </FormLabel>
      )}

      <FormattedTextField
        data={store?.getValue(id) as object | undefined}
        describedBy={fieldDescribedBy(domId, message)}
        flush={flush}
        invalid={hasError}
        label={resolvedLabel ?? ariaLabel ?? id}
        readOnly={Boolean(store?.isReadOnly || store?.isLoading)}
        onChange={(value) => store?.onChange(id, value)}
      />

      <FormFieldNotes domId={domId} error={message} inset={flush} />
    </div>
  );
});
