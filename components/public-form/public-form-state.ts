import type { PublicFormFieldError, PublicFormView } from "@/features/public-form/public-form.schema";

import { parseLocalizedNumberToCanonical } from "@/core/utils/localized-number";
import { appLocaleOrDefault, formattingTagFor } from "@/i18n/locale-registry";

export type FormValue = string | string[] | boolean;

export type FormValues = Record<string, FormValue>;

export type FormErrors = Record<string, PublicFormFieldError>;

type FormField = PublicFormView["fields"][number];

export function initialFormValues(fields: readonly FormField[]): FormValues {
  return Object.fromEntries(
    fields.map((field) => [field.fieldId, field.valueType === "boolean" ? false : field.multiple ? [] : ""]),
  );
}

export function canonicalFormValues(fields: readonly FormField[], values: FormValues, locale: string): FormValues {
  const formattingTag = formattingTagFor(appLocaleOrDefault(locale));
  const canonical = { ...values };
  for (const field of fields) {
    const value = values[field.fieldId];
    if ((field.valueType !== "number" && field.valueType !== "currency") || typeof value !== "string") continue;
    canonical[field.fieldId] = parseLocalizedNumberToCanonical(value, formattingTag) ?? value;
  }
  return canonical;
}

function isEmpty(field: FormField, value: FormValue | undefined): boolean {
  if (field.valueType === "boolean") return value !== true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value !== "string" || value.trim().length === 0;
}

export function missingAnswers(fields: readonly FormField[], values: FormValues): FormErrors {
  const errors: FormErrors = {};
  for (const field of fields)
    if (field.required && isEmpty(field, values[field.fieldId])) errors[field.fieldId] = "required";
  return errors;
}

export function missingFormValues(
  form: Pick<PublicFormView, "fields" | "person" | "consent">,
  values: FormValues,
  contact: { email: string; consent: boolean },
): FormErrors {
  const errors = missingAnswers(form.fields, values);
  if (form.person && contact.email.trim().length === 0) errors.email = "required";
  if (form.consent && !contact.consent) errors.consent = "consent";
  return errors;
}
