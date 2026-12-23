import { useTranslations } from "next-intl";

import { useAppForm } from "./form-context";

export function useFormFieldErrors(id: string) {
  const store = useAppForm();
  const errors = store?.getError(id);
  return { store, errors, hasError: Boolean(errors?.length), message: errors?.join(" ") };
}

export function useFormFieldItemErrors(id: string, itemCount: number) {
  const { store, hasError: hasFieldError } = useFormFieldErrors(id);
  const itemErrors = Array.from({ length: itemCount }, (_, index) =>
    Boolean(store?.getError(`${id}[${index}]`)?.length),
  );
  return { itemErrors, hasError: hasFieldError || itemErrors.some(Boolean) };
}

export function useResolvedFieldLabel(id: string, label: string | null | undefined) {
  const t = useTranslations();

  if (label === null) return undefined;
  if (label !== undefined) return label;

  return t(`Common.inputs.${id}`);
}
