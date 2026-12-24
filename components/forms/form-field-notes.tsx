"use client";

import type { ReactNode } from "react";

import { fieldErrorId, fieldHintId } from "./field-ids";
import { FormFieldError } from "./form-field-error";

type Props = {
  domId: string;
  error?: string;
  hint?: ReactNode;
  inset?: boolean;
};

export function FormFieldNotes({ domId, error, hint, inset = false }: Props) {
  const notes = (
    <>
      {error ? <FormFieldError id={fieldErrorId(domId)}>{error}</FormFieldError> : null}

      {hint ? (
        <p className="text-xs text-muted-foreground" id={fieldHintId(domId)}>
          {hint}
        </p>
      ) : null}
    </>
  );

  if (!inset) return notes;

  return error || hint ? <div className="space-y-1.5 px-3 pb-3">{notes}</div> : null;
}
